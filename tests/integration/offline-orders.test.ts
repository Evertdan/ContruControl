import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { PATCH } from '@/app/api/purchase-orders/[id]/route';
import { GET as PULL } from '@/app/api/sync/pull/route';
import { POST as PUSH } from '@/app/api/sync/push/route';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { captureOrder, keepAsCopy, readOrder, type OrderDraft } from '@/lib/offline/orders';
import { listQueue } from '@/lib/offline/queue';
import { listRecords } from '@/lib/offline/records';
import { LocalStore } from '@/lib/offline/store';
import { startSync, type SyncState } from '@/lib/offline/sync';
import { currentIdentity } from '@/lib/server/session';
import { createCompany, signIn } from './fixtures';

vi.mock('@/lib/server/session', () => ({ currentIdentity: vi.fn(async () => null) }));

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
let [company, store, supplier, site, part, cement] = [] as unknown as [Awaited<ReturnType<typeof createCompany>>, LocalStore, string, string, string, string];
/** The server saves what it gets, and its next answer is lost. */
let loses = false;
beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  for (const [name, value] of Object.entries({ indexedDB: new IDBFactory(), IDBKeyRange, window: new EventTarget(), document: Object.assign(new EventTarget(), { visibilityState: 'visible' }) })) vi.stubGlobal(name, value);
  vi.stubEnv('DATABASE_URL', url);
  vi.stubGlobal('fetch', async (place: string, init?: RequestInit) => {
    const answer = await (place === '/api/sync/push' ? PUSH : PULL)(new Request(`https://app.test${place}`, init));
    if (place === '/api/sync/push' && loses) { loses = false; throw new TypeError('Failed to fetch'); }
    return answer;
  });
});
beforeEach(async () => {
  company = await createCompany(db);
  supplier = await add('suppliers', { name: 'Materiales del Centro' });
  part = await add('budget_categories', { project_id: company.project, name: 'Cimentación' });
  cement = await add('products', { supplier_id: supplier, name: 'Cemento gris 50 kg', unit: 'bulto', current_price_cents: 185_00 });
  site = (await run(sql`select id from inventory_locations where project_id = ${company.project}`))[0]!.id as string;
  const session = await signIn(company, 'resident', [company.project]);
  vi.mocked(currentIdentity).mockResolvedValue(session);
  store = await LocalStore.open({ userId: session.userId, organizationId: company.id });
  await synchronize();
});
afterAll(async () => { vi.unstubAllGlobals(); await db.$client.end(); });

const run = async (query: ReturnType<typeof sql>) => (await company.run((tx) => tx.execute(query))).rows;
async function add(table: string, fields: Record<string, unknown>) {
  const id = randomUUID();
  const all = Object.entries({ id, organization_id: company.id, created_by: 'user', ...fields });
  await run(sql`insert into ${sql.identifier(table)} (${sql.join(all.map(([name]) => sql.identifier(name)), sql`, `)}) values (${sql.join(all.map(([, value]) => sql`${value}`), sql`, `)})`);
  return id;
}
/** Opens the app until it has nothing else to send or to download, or the signal goes. */
const synchronize = () => new Promise<void>((resolve, reject) => {
  const syncing = startSync(store, (state: SyncState) => {
    if (state === 'syncing') return;
    syncing.stop();
    if (state === 'synced' || state === 'offline') resolve(); else reject(new Error(state));
  });
});
const draft = (fields: Partial<OrderDraft> = {}): OrderDraft => ({ id: randomUUID(), supplier_id: supplier, location_id: site, required_date: '2026-01-30', notes: null, items: [{ id: randomUUID(), product_id: cement, budget_category_id: part, quantity: '50' }], ...fields });
const saved = () => run(sql`select id, notes, status, version, subtotal_cents::int as subtotal from purchase_orders order by created_at`);

test('the phone keeps the day of the last price, in the time of the company', async () => {
  // It has no history yet: the phone gets the product all the same.
  expect(await listRecords(store, 'product')).toMatchObject([{ id: cement, priced_on: null }]);
  await run(sql`update organizations set timezone = 'America/Mexico_City' where id = ${company.id}`);
  for (const [at, cents] of [['2026-01-10T18:00:00Z', 170_00], ['2026-01-19T03:00:00Z', 185_00]] as const) await add('product_prices', { product_id: cement, price_cents: cents, created_at: at });
  await store.write(['meta'], async (stores) => { stores('meta').delete('cursor'); });
  await synchronize();
  expect(await listRecords(store, 'product')).toMatchObject([{ id: cement, current_price_cents: 185_00, priced_on: '2026-01-18' }]);
});

test('a draft captured without a signal arrives once, with the price of the catalog', async () => {
  expect((await listRecords<{ id: string }>(store, 'product')).map(({ id }) => id)).toEqual([cement]);
  expect([(await listRecords(store, 'supplier')).length, (await listRecords<{ id: string }>(store, 'place')).map(({ id }) => id)]).toEqual([1, [site]]);
  const order = draft();
  await captureOrder(store, order);
  await captureOrder(store, { ...order, notes: 'Antes de las 10' });
  expect([(await listQueue(store)).length, await readOrder(store, order.id)]).toEqual([1, { draft: { ...order, notes: 'Antes de las 10' }, state: 'pending' }]);
  expect(await saved()).toEqual([]);
  // Each answer is lost, and the person keeps writing.
  for (const notes of ['Por la tarde', 'Después de las 10']) {
    loses = true;
    await synchronize();
    await captureOrder(store, { ...order, notes });
  }
  await synchronize();
  expect(await listQueue(store)).toEqual([]);
  expect(await saved()).toEqual([{ id: order.id, notes: 'Después de las 10', status: 'draft', version: 3, subtotal: 9_250_00 }]);
  await expect.poll(async () => { await synchronize(); return readOrder(store, order.id); }, { timeout: 15_000 }).toMatchObject({ state: 'saved', draft: { notes: 'Después de las 10', items: [{ unit_price_cents: 185_00 }] } });
  // The same with a draft that the phone had already downloaded.
  await captureOrder(store, { ...order, notes: 'El lunes' });
  loses = true;
  await synchronize();
  await captureOrder(store, { ...order, notes: 'El martes' });
  await synchronize();
  expect([await listQueue(store), await saved()]).toMatchObject([[], [{ notes: 'El martes', version: 5 }]]);
});

test('whoever saved first stays, and the other one is kept as a copy', async () => {
  const order = draft();
  await captureOrder(store, order);
  await expect.poll(async () => { await synchronize(); return (await readOrder(store, order.id))?.state; }, { timeout: 15_000 }).toBe('saved');
  const { id, ...rest } = order;
  const other = await PATCH(new Request('https://app.test/', { method: 'PATCH', body: JSON.stringify({ ...rest, version: 1, notes: 'La primera' }) }), { params: Promise.resolve({ id }) });
  expect(other.status).toBe(200);
  await captureOrder(store, { ...order, notes: 'La segunda' });
  await synchronize();
  expect(await readOrder(store, id)).toMatchObject({ state: 'conflict', draft: { notes: 'La segunda' } });
  await expect(captureOrder(store, order)).rejects.toThrow('Decide the conflict first');
  const copy = await keepAsCopy(store, id);
  await synchronize();
  expect(await listQueue(store)).toEqual([]);
  expect(await saved()).toMatchObject([{ id, notes: 'La primera' }, { id: copy, notes: 'La segunda', version: 1 }]);
});
