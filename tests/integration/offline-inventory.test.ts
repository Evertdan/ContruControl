import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { GET as PULL } from '@/app/api/sync/pull/route';
import { POST as PUSH } from '@/app/api/sync/push/route';
import { getAuthContext } from '@/core/access/application/get-auth-context';
import { moveMaterial } from '@/core/inventory/application/move';
import { receiveOrder } from '@/core/orders/application/receive-order';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { captureMove, readMaterials, type Move } from '@/lib/offline/inventory';
import { capture, listQueue } from '@/lib/offline/queue';
import { LocalStore } from '@/lib/offline/store';
import { startSync, type SyncState } from '@/lib/offline/sync';
import { currentIdentity } from '@/lib/server/session';
import { createCompany, signIn } from './fixtures';

vi.mock('@/lib/server/session', () => ({ currentIdentity: vi.fn(async () => null) }));

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
let [company, store, warehouse, site, cement] = [] as unknown as [Awaited<ReturnType<typeof createCompany>>, LocalStore, string, string, string];
/** The server saves what it gets, and its next answer is lost. */
let loses = false;
/** The signal goes after sending and before downloading. */
let isCut = false;
beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  for (const [name, value] of Object.entries({ indexedDB: new IDBFactory(), IDBKeyRange, window: new EventTarget(), document: Object.assign(new EventTarget(), { visibilityState: 'visible' }) })) vi.stubGlobal(name, value);
  vi.stubEnv('DATABASE_URL', url);
  vi.stubGlobal('fetch', async (place: string, init?: RequestInit) => {
    if (isCut && place.startsWith('/api/sync/pull')) throw new TypeError('Failed to fetch');
    const answer = await (place === '/api/sync/push' ? PUSH : PULL)(new Request(`https://app.test${place}`, init));
    if (place === '/api/sync/push' && loses) { loses = false; throw new TypeError('Failed to fetch'); }
    return answer;
  });
});
beforeEach(async () => {
  company = await createCompany(db);
  warehouse = await add('inventory_locations', { name: 'Bodega central', kind: 'warehouse' });
  cement = await add('materials', { name: 'Cemento gris', unit: 'bulto', last_cost_cents: 185_00 });
  await add('stock_movements', { material_id: cement, type: 'adjustment', to_location_id: warehouse, quantity: '40', occurred_on: '2026-01-10', reason: 'Conteo' });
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
const day = '2026-01-20';
const carry = (quantity: string, more = {}): Move => ({ type: 'transfer', material_id: cement, from_location_id: warehouse, to_location_id: site, quantity, carried_by: 'Luis', occurred_on: day, ...more });
const use = (quantity: string): Move => ({ type: 'consumption', material_id: cement, location_id: site, quantity, occurred_on: day });
/** What the phone says that there is. */
async function known() {
  const { materials, waiting } = await readMaterials(store);
  const of = (id: string) => materials[0]!.places.find((one) => one.location_id === id)?.quantity;
  return { warehouse: of(warehouse), site: of(site), waiting: waiting.map(({ state }) => state) };
}
const moved = () => run(sql`select type, trim_scale(quantity)::text as quantity, occurred_on::text as day from stock_movements where reason is distinct from 'Conteo' order by created_at`);

test('what is moved and used without a signal arrives once, with its day, and the phone always knows what is left', async () => {
  expect(await known()).toEqual({ warehouse: '40', site: undefined, waiting: [] });
  expect(JSON.stringify(await readMaterials(store))).not.toContain('cost');
  await captureMove(store, carry('12.5'));
  await captureMove(store, use('20'));
  expect(await known()).toEqual({ warehouse: '27.5', site: '-7.5', waiting: ['pending', 'pending'] });
  loses = true;
  await synchronize();
  isCut = true;
  await synchronize();
  isCut = false;
  expect(await known()).toEqual({ warehouse: '27.5', site: '-7.5', waiting: [] });
  await synchronize();
  expect(await known()).toEqual({ warehouse: '27.5', site: '-7.5', waiting: [] });
  expect(await moved()).toEqual([{ type: 'transfer', quantity: '12.5', day }, { type: 'consumption', quantity: '20', day }]);
  expect(await run(sql`select sum(amount_cents)::int as cost from cost_entries`)).toEqual([{ cost: 12.5 * 185_00 }]);
});

test('a movement that is refused moves nothing, and stays with its reason', async () => {
  await captureMove(store, carry('5'));
  await run(sql`update projects set status = 'suspended', status_changed_at = '2026-01-15T18:00:00Z' where id = ${company.project}`);
  await synchronize();
  expect(await known()).toEqual({ warehouse: '40', site: undefined, waiting: ['rejected'] });
  expect((await listQueue(store))[0]!.error!.code).toBe('INVALID_TRANSITION');
  await expect(captureMove(store, use('0'))).rejects.toThrow('A movement moves something');
  await expect(captureMove(store, use('1,5'))).rejects.toThrow('INVALID_DECIMAL');
});

test('what others move, and what arrives of an order, comes down with the material', async () => {
  const change = async () => { await synchronize(); return known(); };
  await moveMaterial(await getAuthContext(await signIn(company, 'admin')), { id: randomUUID(), type: 'transfer', material_id: cement, from_location_id: warehouse, to_location_id: site, quantity: '4', carried_by: 'Ana' }, db);
  await expect.poll(change, { timeout: 15_000 }).toMatchObject({ warehouse: '36', site: '4' });
  const suggested = async () => (await readMaterials(store)).materials[0]!.places.map(({ location_id, budget_category_id }) => [location_id === site, budget_category_id]).sort();
  expect(await suggested()).toEqual([[false, null], [true, null]]);
  const supplier = await add('suppliers', { name: 'Materiales del Centro' });
  const product = await add('products', { supplier_id: supplier, material_id: cement, name: 'Cemento', unit: 'bulto', current_price_cents: 185_00 });
  const part = await add('budget_categories', { project_id: company.project, name: 'Cimentación' });
  const order = await add('purchase_orders', { supplier_id: supplier, project_id: company.project, location_id: site, tax_rate: 0.16, status: 'approved', folio: 'PED-1', subtotal_cents: 185_00, tax_cents: 0, total_cents: 185_00 });
  const line = await add('purchase_order_items', { order_id: order, product_id: product, budget_category_id: part, product_name: 'Cemento', unit: 'bulto', quantity: 1, unit_price_cents: 185_00, total_cents: 185_00 });
  await receiveOrder(await getAuthContext(await signIn(company, 'admin')), order, { id: randomUUID(), received_at: '2026-01-21T16:00:00Z', items: [{ order_item_id: line, ok_quantity: '1' }] }, db);
  await expect.poll(change, { timeout: 15_000 }).toMatchObject({ warehouse: '36', site: '5' });
  // The line where it was charged is what the phone suggests when it leaves.
  expect(await suggested()).toEqual([[false, null], [true, part]]);
  await captureMove(store, { type: 'transfer', material_id: cement, from_location_id: site, to_location_id: warehouse, quantity: '1', carried_by: 'Luis', occurred_on: '2026-01-22', from_budget_category_id: part });
  await synchronize();
  expect(await run(sql`select sum(amount_cents)::int as cost from cost_entries where budget_category_id = ${part}`)).toEqual([{ cost: 0 }]);
  // Of two lines, the one of the latest day, even if an older one arrives after.
  const roof = await add('budget_categories', { project_id: company.project, name: 'Losa' });
  await captureMove(store, carry('2', { occurred_on: '2026-01-23', budget_category_id: roof }));
  await captureMove(store, carry('1', { budget_category_id: part }));
  await synchronize();
  await expect.poll(async () => { await synchronize(); return suggested(); }, { timeout: 15_000 }).toEqual([[false, null], [true, roof]]);
  const { userId } = (await currentIdentity())!;
  const { changes } = await (await PULL(new Request(`https://app.test/?${new URLSearchParams({ user_id: userId, organization_id: company.id })}`))).json();
  const { record } = changes.find((one: { type: string }) => one.type === 'material');
  expect(record.places.find((one: { location_id: string }) => one.location_id === site)).toEqual({ location_id: site, quantity: '7', minimum_quantity: null, budget_category_id: roof });
  expect(JSON.stringify(record)).not.toMatch(/cost|cents/);
  // The same delivery charged it to two lines: nobody knows which one, so the person chooses.
  const both = await add('purchase_orders', { supplier_id: supplier, project_id: company.project, location_id: site, tax_rate: 0.16, status: 'approved', folio: 'PED-2', subtotal_cents: 370_00, tax_cents: 0, total_cents: 370_00 });
  const item = (position: number, budget_category_id: string) => add('purchase_order_items', { order_id: both, product_id: product, budget_category_id, product_name: 'Cemento', unit: 'bulto', quantity: 2, unit_price_cents: 185_00, total_cents: 370_00, position });
  const [first, second] = [await item(0, part), await item(1, roof)];
  const arrives = async (day: string, ...lines: string[]) => receiveOrder(await getAuthContext(await signIn(company, 'admin')), both, { id: randomUUID(), received_at: `${day}T16:00:00Z`, items: lines.map((order_item_id) => ({ order_item_id, ok_quantity: '1' })) }, db);
  await arrives('2026-01-24', first, second);
  await expect.poll(async () => { await synchronize(); return suggested(); }, { timeout: 15_000 }).toEqual([[false, null], [true, null]]);
  // A later delivery of one line says it again.
  await arrives('2026-01-25', first);
  await expect.poll(async () => { await synchronize(); return suggested(); }, { timeout: 15_000 }).toEqual([[false, null], [true, part]]);
});

test('a count that comes from a queue is refused, because what it compares with may be old', async () => {
  await capture(store, 'stock_movement.create', { id: randomUUID(), type: 'adjustment', material_id: cement, location_id: warehouse, counted_quantity: '1', reason: 'Conteo' });
  await synchronize();
  expect(await listQueue(store)).toMatchObject([{ state: 'rejected', error: { fields: { type: 'Un ajuste necesita conexión.' } } }]);
  expect(await moved()).toEqual([]);
});
