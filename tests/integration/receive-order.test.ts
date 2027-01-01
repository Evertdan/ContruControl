import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { POST as CLOSE } from '@/app/api/purchase-orders/[id]/close/route';
import { POST as RECEIVE } from '@/app/api/purchase-orders/[id]/receptions/route';
import { GET as READ } from '@/app/api/purchase-orders/[id]/route';
import type { Role } from '@/core/shared/permissions';
import { getAuthContext } from '@/core/access/application/get-auth-context';
import { requestUpload } from '@/core/files/application/files';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { findFileRecords } from '@/db/files';
import { currentIdentity } from '@/lib/server/session';
import type { Storage } from '@/lib/server/storage';
import { createCompany, signIn } from './fixtures';

vi.mock('@/lib/server/session', () => ({ currentIdentity: vi.fn(async () => null) }));

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
let company: Awaited<ReturnType<typeof createCompany>>;
let [order, site, cement, gravel, cementLine, gravelLine] = ['', '', '', '', '', ''];
let me = '';
beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  vi.stubEnv('DATABASE_URL', url);
});
beforeEach(async () => {
  company = await createCompany(db);
  site = (await run(sql`select id from inventory_locations where project_id = ${company.project}`))[0]!.id as string;
  cement = await add('materials', { name: 'Cemento', unit: 'bulto' });
  gravel = await add('materials', { name: 'Grava', unit: 'm³' });
  ({ order, cementLine, gravelLine } = await approved());
  await as('resident');
});
afterAll(() => db.$client.end());

async function as(role: Role, projects = [company.project]) {
  const session = await signIn(company, role, projects);
  me = session.userId;
  vi.mocked(currentIdentity).mockResolvedValue(session);
  return getAuthContext(session);
}
const run = async (query: ReturnType<typeof sql>) => (await company.run((tx) => tx.execute(query))).rows;
async function add(table: string, fields: Record<string, unknown>) {
  const id = randomUUID();
  const all = Object.entries({ id, organization_id: company.id, created_by: 'user', ...fields });
  await run(sql`insert into ${sql.identifier(table)} (${sql.join(all.map(([name]) => sql.identifier(name)), sql`, `)}) values (${sql.join(all.map(([, value]) => sql`${value}`), sql`, `)})`);
  return id;
}
/** 50 bags of cement at $185 and 5 m³ of gravel at $450, for the project. */
async function approved(status = 'approved') {
  const supplier = await add('suppliers', { name: 'Materiales del Centro' });
  const part = await add('budget_categories', { project_id: company.project, name: `Cimentación ${randomUUID()}` });
  const order = await add('purchase_orders', { supplier_id: supplier, project_id: company.project, location_id: site, tax_rate: 0.16, status, folio: `PED-${randomUUID()}`, subtotal_cents: 11_500_00, tax_cents: 1_840_00, total_cents: 13_340_00 });
  const line = async (material: string, name: string, unit: string, quantity: number, price: number, position: number) => {
    const product = await add('products', { supplier_id: supplier, material_id: material, name, unit, current_price_cents: price });
    return add('purchase_order_items', { order_id: order, product_id: product, budget_category_id: part, product_name: name, unit, quantity, unit_price_cents: price, total_cents: quantity * price, position });
  };
  return { order, cementLine: await line(cement, 'Cemento gris', 'bulto', 50, 185_00, 0), gravelLine: await line(gravel, 'Grava 3/4', 'm³', 5, 450_00, 1) };
}
async function ask(route: typeof RECEIVE | typeof READ, id: string, body?: object) {
  const answer = await route(new Request('https://app.test/', body && { method: 'POST', body: JSON.stringify(body) }), { params: Promise.resolve({ id }) });
  return { status: answer.status, body: await answer.json() };
}
const some = (order_item_id: string, ok_quantity: string, more: object = {}) => ({ order_item_id, ok_quantity, ...more });
const delivery = (items: object[], more: object = {}) => ({ id: randomUUID(), received_at: '2026-01-30T16:00:00.000Z', items, ...more });
const receive = (items: object[], more: object = {}) => ask(RECEIVE, order, delivery(items, more));
const stock = async () => (await run(sql`select m.name, trim_scale(s.quantity)::text as quantity from material_stock s join materials m on m.id = s.material_id where location_id = ${site} order by m.name`)).map(({ name, quantity }) => [name, quantity]);

test('what arrives incomplete leaves the order partial, and only what is right counts', async () => {
  const { status, body } = await receive([some(cementLine, '50'), some(gravelLine, '3.5', { damaged_quantity: '0.5', reason: 'Venía mojada' })], { notes: 'Traen el resto el viernes' });
  expect(status).toBe(201);
  expect(body.reception).toMatchObject({ received_by: me, needs_review: false, notes: 'Traen el resto el viernes', items: [
    { product_name: 'Cemento gris', ok_quantity: '50', missing_quantity: '0', damaged_quantity: '0', reason: null },
    { product_name: 'Grava 3/4', ok_quantity: '3.5', missing_quantity: '1', damaged_quantity: '0.5', reason: 'Venía mojada' }] });
  expect(body.order).toMatchObject({ status: 'partial', items: [{ received_quantity: '50' }, { received_quantity: '3.5' }] });
  expect(await stock()).toEqual([['Cemento', '50'], ['Grava', '3.5']]);
  expect(await run(sql`select type, unit_cost_cents::int as cost, occurred_on::text as day from stock_movements where material_id = ${gravel}`)).toEqual([{ type: 'reception', cost: 450_00, day: '2026-01-30' }]);
  expect((await run(sql`select last_cost_cents::int as cost from materials where id = ${cement}`))[0]).toEqual({ cost: 185_00 });

  expect((await receive([some(gravelLine, '1.5')], { received_at: '2026-02-01T16:00:00Z' })).body.order.status).toBe('received');
  const { receptions } = (await ask(READ, order)).body;
  expect(receptions.map(({ received_at }: { received_at: string }) => received_at)).toEqual(['2026-02-01T16:00:00.000Z', '2026-01-30T16:00:00.000Z']);
});

test('two people who receive the same at once do not go over the order without knowing it', async () => {
  const answers = await Promise.all([receive([some(cementLine, '30')]), receive([some(cementLine, '30')])]);
  expect(answers.map(({ status }) => status).sort()).toEqual([201, 422]);
  expect(answers.find(({ status }) => status === 422)!.body.error.fields).toEqual({ 'items.0.ok_quantity': 'Solo faltan 20 bultos.' });
  const { body } = await receive([some(cementLine, '30')], { accepts_excess: true });
  expect(body).toMatchObject({ reception: { needs_review: true, items: [{ missing_quantity: '0', excess_quantity: '10', excess_decision: null }] }, order: { status: 'partial' } });
  expect(await stock()).toEqual([['Cemento', '60']]);
  expect((await receive([some(cementLine, '1')])).body.error.fields).toEqual({ 'items.0.ok_quantity': 'Este material ya se recibió completo.' });
  expect((await receive([some(gravelLine, '5', { damaged_quantity: '1' })])).body.error.fields).toEqual({ 'items.0.ok_quantity': 'Solo faltan 5 m³.' });
});

test('the same delivery sent twice is saved once', async () => {
  const asked = delivery([some(cementLine, '10')]);
  const [first, second] = await Promise.all([ask(RECEIVE, order, asked), ask(RECEIVE, order, asked)]);
  expect([first.status, second.status].sort()).toEqual([200, 201]);
  expect(second.body).toEqual(first.body);
  expect((await ask(RECEIVE, order, { ...asked, notes: 'Otra' })).body.error.code).toBe('IDEMPOTENCY_CONFLICT');
  const other = await approved();
  expect((await ask(RECEIVE, other.order, asked)).body.error.code).toBe('IDEMPOTENCY_CONFLICT');
  expect(await stock()).toEqual([['Cemento', '10']]);
});

test('with the clock of the phone ahead, the moment is the one of the server, and sending it again changes nothing', async () => {
  const ahead = delivery([some(cementLine, '2')], { received_at: new Date(Date.now() + 86_400_000).toISOString() });
  const from = Date.now();
  const first = await receive(ahead.items, ahead);
  expect(first.status).toBe(201);
  const saved = first.body.reception.received_at;
  expect([Date.parse(saved) >= from, Date.parse(saved) <= Date.now()]).toEqual([true, true]);
  const again = await receive(ahead.items, ahead);
  expect([again.status, again.body.reception.received_at]).toEqual([200, saved]);
  expect((await receive([some(cementLine, '1')], { id: ahead.id, received_at: ahead.received_at })).body.error.code).toBe('IDEMPOTENCY_CONFLICT');
  expect((await receive(ahead.items, { id: ahead.id, received_at: '2026-01-30T16:00:00Z' })).body.error.code).toBe('IDEMPOTENCY_CONFLICT');
  expect(await stock()).toEqual([['Cemento', '2']]);
});

test('an order is received only when it was approved, by who may', async () => {
  for (const status of ['draft', 'pending_approval', 'rejected', 'cancelled']) {
    const { order: id, cementLine: line } = await approved(status);
    expect((await ask(RECEIVE, id, delivery([some(line, '1')], { accepts_excess: true }))).body.error).toMatchObject({ code: 'INVALID_TRANSITION' });
  }
  const other = await approved();
  expect((await receive([some(other.cementLine, '1')])).body.error.fields).toEqual({ 'items.0.order_item_id': 'Este material no es del pedido.' });
  for (const [items, more] of [[[], {}], [[some(cementLine, '0')], {}], [[some(cementLine, '1'), some(cementLine, '1')], {}], [[some(cementLine, '1')], { received_by: 'nobody' }], [[some(cementLine, '1')], { received_at: 'mañana' }]] as const) {
    expect((await receive([...items], more)).status).toBe(422);
  }
  await as('accountant');
  expect((await receive([some(cementLine, '1')])).status).toBe(403);
  await as('resident', []);
  expect((await receive([some(cementLine, '1')])).status).toBe(404);
  expect(await stock()).toEqual([]);
});

test('a manager receives what arrives at their projects, and nothing of the others', async () => {
  await as('manager');
  expect((await receive([some(cementLine, '1')])).status).toBe(201);
  await as('manager', []);
  expect((await receive([some(cementLine, '1')])).status).toBe(404);
});

test('a partial order is closed with what is missing, and what arrives later has to be reviewed', async () => {
  const { version } = (await ask(READ, order)).body;
  expect((await ask(CLOSE, order, { version })).body.error.code).toBe('INVALID_TRANSITION');
  const partial = (await receive([some(cementLine, '0', { damaged_quantity: '50' })])).body.order;
  expect(partial).toMatchObject({ status: 'partial', items: [{ received_quantity: '0' }, {}] });
  expect((await ask(CLOSE, order, { version })).body.error.code).toBe('VERSION_CONFLICT');
  const { version: seen } = (await receive([some(gravelLine, '1')])).body.order;
  expect((await ask(CLOSE, order, { version: partial.version })).body.error.code).toBe('VERSION_CONFLICT');
  partial.version = seen;
  const { body } = await ask(CLOSE, order, { version: partial.version, reason: 'Ya no lo tienen' });
  expect(body).toMatchObject({ status: 'closed', status_reason: 'Ya no lo tienen' });
  expect((await ask(CLOSE, order, { version: partial.version, reason: 'Ya no lo tienen' })).body).toEqual(body);
  expect((await receive([some(gravelLine, '4')])).body.error.code).toBe('INVALID_TRANSITION');
  expect((await receive([some(gravelLine, '4')], { accepts_excess: true })).body).toMatchObject({ reception: { needs_review: true }, order: { status: 'closed', status_reason: 'Ya no lo tienen' } });
  expect(await run(sql`select 1 from audit_log where entity_id = ${order} and changes ? 'status_reason'`)).toHaveLength(1);
});

test('a product of no material goes to no stock and is named, and an old delivery does not change the last cost', async () => {
  await receive([some(cementLine, '1')], { received_at: '2026-02-01T16:00:00Z' });
  await run(sql`update purchase_order_items set unit_price_cents = 1 where id = ${cementLine}`);
  await run(sql`update products set material_id = null where name = 'Grava 3/4'`);
  expect((await receive([some(cementLine, '1'), some(gravelLine, '1')])).body.unstocked).toEqual(['Grava 3/4']);
  expect(await stock()).toEqual([['Cemento', '2']]);
  expect((await run(sql`select last_cost_cents::int as cost from materials where id = ${cement}`))[0]).toEqual({ cost: 185_00 });
});

test('two orders with the same materials are received at the same time', async () => {
  const other = await approved();
  const both = [ask(RECEIVE, order, delivery([some(cementLine, '1'), some(gravelLine, '1')])), ask(RECEIVE, other.order, delivery([some(other.gravelLine, '1'), some(other.cementLine, '1')]))];
  expect((await Promise.all(both)).map(({ status }) => status)).toEqual([201, 201]);
  expect(await stock()).toEqual([['Cemento', '2'], ['Grava', '2']]);
});

const debts = () => run(sql`select subtotal_cents::int as subtotal, tax_cents::int as tax, due_date::text as due, status from payables order by created_at`);
const costs = async () => (await run(sql`select amount_cents::int as amount from cost_entries where project_id = ${company.project} and category = 'materials' and source_type = 'reception_item' and budget_category_id is not null and occurred_on = '2026-01-30' order by created_at, amount_cents`)).map(({ amount }) => amount);

test('each delivery is owed once, and together they add up to the order', async () => {
  await run(sql`update suppliers set credit_days = 15`);
  // $333.33 for 0.7 m³: no part is exact.
  await run(sql`update purchase_order_items set quantity = 0.7, unit_price_cents = 33333, total_cents = 23333 where id = ${gravelLine}`);
  const asked = delivery([some(gravelLine, '0.3333')]);
  await ask(RECEIVE, order, asked);
  await ask(RECEIVE, order, asked);
  expect(await debts()).toEqual([{ subtotal: 11_110, tax: 1_778, due: '2026-02-14', status: 'open' }]);
  await receive([some(gravelLine, '0.3667')]);
  const all = await debts();
  expect(all).toHaveLength(2);
  expect([all.reduce((sum, one) => sum + (one.subtotal as number), 0), all.reduce((sum, one) => sum + (one.tax as number), 0)]).toEqual([23_333, 3_733]);
  expect((await costs()).reduce((sum: number, amount) => sum + (amount as number), 0)).toBe(23_333);
});

test('what is damaged or was not asked for is not owed', async () => {
  await receive([some(cementLine, '0', { damaged_quantity: '50' })]);
  expect([await debts(), await costs()]).toEqual([[], []]);
  await receive([some(cementLine, '60')], { accepts_excess: true });
  expect([(await debts()).map(({ subtotal }) => subtotal), await costs()]).toEqual([[9_250_00], [9_250_00]]);
  await receive([some(cementLine, '5')], { accepts_excess: true });
  expect(await debts()).toHaveLength(1);
});

test('what goes to a warehouse is owed, and it is not yet a cost of any project', async () => {
  const warehouse = await add('inventory_locations', { name: 'Bodega Norte', kind: 'warehouse' });
  await run(sql`update purchase_order_items set budget_category_id = null where order_id = ${order}`);
  await run(sql`update purchase_orders set project_id = null, location_id = ${warehouse} where id = ${order}`);
  await as('admin');
  const { status, body } = await receive([some(gravelLine, '5')]);
  expect(status).toBe(201);
  const storage = { uploadLink: async () => 'https://storage.test/upload' } as unknown as Storage;
  const photo = { id: randomUUID(), name: 'grava.jpg', type: 'image/jpeg', size: 10, sha256: 'a'.repeat(64), reception_id: body.reception.id };
  await requestUpload({ db, storage }, await as('admin'), photo);
  expect((await company.run((tx) => findFileRecords(tx, photo.id))).records).toMatchObject([{ action: 'material.read', projectId: null }]);
  expect([(await debts()).map(({ subtotal }) => subtotal), await run(sql`select 1 from cost_entries`)]).toEqual([[2_250_00], []]);
});

test('a delivery has photos and its note, from who can receive', async () => {
  const storage = { uploadLink: async () => 'https://storage.test/upload' } as unknown as Storage;
  const { body: { reception } } = await receive([some(cementLine, '1')]);
  const note = { id: randomUUID(), name: 'remision.pdf', type: 'application/pdf', size: 10, sha256: 'a'.repeat(64), reception_id: reception.id };
  await requestUpload({ db, storage }, await as('resident'), note);
  expect((await ask(READ, order)).body.receptions[0].files).toEqual([{ id: note.id, name: 'remision.pdf', type: 'application/pdf', status: 'pending' }]);
  expect((await company.run((tx) => findFileRecords(tx, note.id))).records).toMatchObject([{ action: 'order.read', projectId: company.project }]);
  await expect(requestUpload({ db, storage }, await as('accountant'), { ...note, id: randomUUID() })).rejects.toMatchObject({ code: 'FORBIDDEN' });
  await expect(requestUpload({ db, storage }, await as('resident', []), { ...note, id: randomUUID() })).rejects.toMatchObject({ code: 'NOT_FOUND' });
});
