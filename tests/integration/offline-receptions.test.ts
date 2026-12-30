import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { GET as READ } from '@/app/api/purchase-orders/[id]/route';
import { GET as PULL } from '@/app/api/sync/pull/route';
import { POST as PUSH } from '@/app/api/sync/push/route';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { listPhotos } from '@/lib/offline/photos';
import { listQueue } from '@/lib/offline/queue';
import { captureReception, readExpected } from '@/lib/offline/receptions';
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
/** The deliveries whose photo went up. */
let sent: string[] = [];
/** The signal goes after sending and before downloading. */
let isCut = false;
beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  for (const [name, value] of Object.entries({ indexedDB: new IDBFactory(), IDBKeyRange, window: new EventTarget(), document: Object.assign(new EventTarget(), { visibilityState: 'visible' }) })) vi.stubGlobal(name, value);
  vi.stubEnv('DATABASE_URL', url);
  vi.stubGlobal('fetch', async (place: string, init?: RequestInit) => {
    if (place === '/api/files') sent.push(JSON.parse(init!.body as string).reception_id);
    if (isCut && place.startsWith('/api/sync/pull')) throw new TypeError('Failed to fetch');
    if (place.startsWith('/api/files')) return Response.json({});
    const answer = await (place === '/api/sync/push' ? PUSH : PULL)(new Request(`https://app.test${place}`, init));
    if (place === '/api/sync/push' && loses) { loses = false; throw new TypeError('Failed to fetch'); }
    return answer;
  });
});
beforeEach(async () => {
  company = await createCompany(db);
  sent = [];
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
async function approved() {
  const order = await add('purchase_orders', { supplier_id: supplier, project_id: company.project, location_id: site, tax_rate: 0.16, status: 'approved', folio: `PED-${randomUUID()}`, subtotal_cents: 9_250_00, tax_cents: 1_480_00, total_cents: 10_730_00 });
  const line = await add('purchase_order_items', { order_id: order, product_id: cement, budget_category_id: part, product_name: 'Cemento gris 50 kg', unit: 'bulto', quantity: 50, unit_price_cents: 185_00, total_cents: 9_250_00 });
  await run(sql`insert into change_log (organization_id, entity_type, entity_id, project_id, operation) values (${company.id}, 'purchase_order', ${order}, ${company.project}, 'upsert')`);
  await expect.poll(async () => { await synchronize(); return readExpected(store, order); }, { timeout: 15_000 }).toBeDefined();
  return { order, line };
}
const saved = async (order: string) => (await READ(new Request('https://app.test/'), { params: Promise.resolve({ id: order }) })).json();
const photo = { name: 'remision.jpg', type: 'image/jpeg' as const, bytes: new ArrayBuffer(10) };

test('a delivery captured without a signal arrives once, and its photo goes after it', async () => {
  const { order, line } = await approved();
  await captureReception(store, { order_id: order, items: [{ order_item_id: line, ok_quantity: '30', damaged_quantity: '2' }], notes: 'Traen el resto el viernes' }, [photo]);
  expect(await readExpected(store, order)).toMatchObject({ order: { status: 'approved' }, items: [{ quantity: '50', received_quantity: '0', pending_quantity: '20' }], waiting: [{ state: 'pending' }] });
  expect((await saved(order)).receptions).toEqual([]);
  loses = true;
  await synchronize();
  await synchronize();
  const { status, receptions } = await saved(order);
  expect([status, receptions]).toMatchObject(['partial', [{ needs_review: false, notes: 'Traen el resto el viernes', items: [{ ok_quantity: '30', damaged_quantity: '2', missing_quantity: '18' }] }]]);
  expect([await listQueue(store), sent]).toEqual([[], [receptions[0].id]]);
  await expect.poll(async () => { await synchronize(); return readExpected(store, order); }, { timeout: 15_000 }).toMatchObject({ order: { status: 'partial' }, items: [{ pending_quantity: '20' }], waiting: [] });
});

test('two phones without a signal receive the same: both are saved, and somebody has to review it', async () => {
  await signIn(company, 'admin');
  await signIn(company, 'manager', [company.project]);
  await signIn(company, 'manager'); // who is not in the project is not told
  const { order, line } = await approved();
  await expect(captureReception(store, { order_id: order, items: [{ order_item_id: line, ok_quantity: '1,5' }] })).rejects.toThrow('INVALID_DECIMAL');
  await captureReception(store, { order_id: order, items: [{ order_item_id: line, ok_quantity: '50' }] });
  await captureReception(store, { order_id: order, items: [{ order_item_id: line, ok_quantity: '50' }] });
  expect((await readExpected(store, order))!.items[0]!.pending_quantity).toBe('0');
  isCut = true;
  await synchronize();
  isCut = false;
  expect(await readExpected(store, order)).toMatchObject({ items: [{ pending_quantity: '0' }], waiting: [] });
  const { status, receptions } = await saved(order);
  expect([status, receptions.map(({ needs_review }: { needs_review: boolean }) => needs_review).sort()]).toEqual(['received', [false, true]]);
  expect(await run(sql`select subtotal_cents::int as subtotal from payables`)).toEqual([{ subtotal: 9_250_00 }]);
  // Who captured it could not know, and who approves orders decides what to do with it.
  const told = await run(sql`select m.role, n.type, n.title, n.body, n.entity_id from notifications n join team_members m on m.user_id = n.user_id order by m.role`);
  const [{ folio }] = await run(sql`select folio from purchase_orders where id = ${order}`) as [{ folio: string }];
  const notice = { type: 'approvals', title: 'Entrega por revisar', body: `${folio}: llegó más de lo que faltaba.`, entity_id: order };
  expect(told).toEqual([{ role: 'admin', ...notice }, { role: 'manager', ...notice }, { role: 'resident', ...notice }]);
  await synchronize();
  expect(await run(sql`select 1 from notifications`)).toHaveLength(3);
});

test('a delivery of an order that was cancelled is refused, and stays in the phone with its reason', async () => {
  const { order, line } = await approved();
  await captureReception(store, { order_id: order, items: [{ order_item_id: line, ok_quantity: '50' }] }, [photo]);
  await run(sql`update purchase_orders set status = 'cancelled' where id = ${order}`);
  await synchronize();
  expect(await readExpected(store, order)).toMatchObject({ items: [{ pending_quantity: '50' }], waiting: [{ state: 'rejected', error: { code: 'INVALID_TRANSITION', message: 'Este pedido se canceló. No se puede recibir.' } }] });
  expect([(await saved(order)).receptions, (await listPhotos(store)).length, sent]).toEqual([[], 1, []]);
});
