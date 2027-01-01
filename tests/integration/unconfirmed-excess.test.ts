import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { POST as MOVE } from '@/app/api/inventory/movements/route';
import { POST as RESOLVE } from '@/app/api/purchase-orders/[id]/excess/route';
import { POST as VOID } from '@/app/api/purchase-orders/[id]/receptions/[receptionId]/void/route';
import { POST as RECEIVE } from '@/app/api/purchase-orders/[id]/receptions/route';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { currentIdentity } from '@/lib/server/session';
import { createCompany, signIn } from './fixtures';

vi.mock('@/lib/server/session', () => ({ currentIdentity: vi.fn(async () => null) }));

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
type Place = { project: string; place: string };
let company: Awaited<ReturnType<typeof createCompany>>;
let [warehouse, pipe, supplier_id] = ['', '', ''];
let places: { general: Place; exempt: Place };
beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  vi.stubEnv('DATABASE_URL', url);
});
beforeEach(async () => {
  company = await createCompany(db);
  const exempt = randomUUID();
  await run(sql`insert into projects (id, organization_id, created_by, client_id, name, location, contract_cents, tax_kind, tax_rate, start_date, execution_days) select ${exempt}, organization_id, 'user', client_id, 'Casa exenta', location, 100, 'exempt', 0, start_date, 30 from projects where id = ${company.project}`);
  const at = async (project: string) => ({ project, place: (await run(sql`select id from inventory_locations where project_id = ${project}`))[0]!.id as string });
  places = { general: await at(company.project), exempt: await at(exempt) };
  warehouse = await add('inventory_locations', { name: 'Bodega central', kind: 'warehouse' });
  pipe = await add('materials', { name: 'Tubo', unit: 'pza' });
  supplier_id = await add('suppliers', { name: 'Materiales del Centro' });
  vi.mocked(currentIdentity).mockResolvedValue(await signIn(company, 'admin'));
});
afterAll(() => db.$client.end());

const run = async (query: ReturnType<typeof sql>) => (await company.run((tx) => tx.execute(query))).rows;
async function add(table: string, fields: Record<string, unknown>) {
  const id = randomUUID();
  const all = Object.entries({ id, organization_id: company.id, created_by: 'user', ...fields });
  await run(sql`insert into ${sql.identifier(table)} (${sql.join(all.map(([name]) => sql.identifier(name)), sql`, `)}) values (${sql.join(all.map(([, value]) => sql`${value}`), sql`, `)})`);
  return id;
}
async function post(route: typeof RECEIVE | typeof VOID, id: string, body: object, receptionId = '') {
  const answer = await route(new Request('https://app.test/', { method: 'POST', body: JSON.stringify(body) }), { params: Promise.resolve({ id, receptionId }) });
  return { status: answer.status, body: await answer.json() };
}
type Ordered = { order: string; lines: string[] };
/** An order of the same material, with one line for each quantity and price. */
async function ask(to: Place, ...wanted: [quantity: number, price: number][]): Promise<Ordered> {
  const subtotal = wanted.reduce((sum, [quantity, price]) => sum + quantity * price, 0);
  const tax = Math.round(subtotal * 0.16);
  const order = await add('purchase_orders', { supplier_id, project_id: to.project, location_id: to.place, tax_rate: 0.16, status: 'approved', folio: `PED-${randomUUID()}`, subtotal_cents: subtotal, tax_cents: tax, total_cents: subtotal + tax });
  const lines: string[] = [];
  for (const [position, [quantity, price]] of wanted.entries()) {
    const product_id = await add('products', { supplier_id, material_id: pipe, name: 'Tubo', unit: 'pza', current_price_cents: price });
    lines.push(await add('purchase_order_items', { order_id: order, product_id, product_name: 'Tubo', unit: 'pza', quantity, unit_price_cents: price, total_cents: quantity * price, position }));
  }
  return { order, lines };
}
async function arrive({ order, lines }: Ordered, ...counts: number[]): Promise<{ id: string; items: { id: string }[] }> {
  const items = counts.map((count, index) => ({ order_item_id: lines[index], ok_quantity: String(count) }));
  const { status, body } = await post(RECEIVE, order, { id: randomUUID(), received_at: '2026-01-10T16:00:00.000Z', accepts_excess: true, items });
  expect(status).toBe(201);
  return body.reception;
}
const resolve = ({ order }: Ordered, { id }: { id: string }, answer = 'arrived', request: string = randomUUID()) => post(RESOLVE as typeof RECEIVE, order, { id: request, reception_item_id: id, answer });
const annul = async ({ order }: Ordered, { id }: { id: string }) => expect((await post(VOID, order, { reason: 'Precio equivocado' }, id)).status).toBe(200);
const send = async (body: object) => (await MOVE(new Request('https://app.test/', { method: 'POST', body: JSON.stringify({ id: randomUUID(), material_id: pipe, ...body }) }))).status;
const transfer = (from: string, to: string, count: number, more = {}) => ({ type: 'transfer', from_location_id: from, to_location_id: to, quantity: String(count), carried_by: 'Luis', ...more });
const move = async (...args: Parameters<typeof transfer>) => expect(await send(transfer(...args))).toBe(201);
const net = async ({ project }: Place) => Number((await run(sql`select coalesce(sum(amount_cents), 0)::int as cents from cost_entries where project_id = ${project}`))[0]!.cents);
const kinds = ['exempt', 'general'] as const;
/** What a project of each kind pays for $100 without VAT. */
const paid = { exempt: 116_00, general: 100_00 };

test.each(kinds)('a %s project pays what is confirmed and was used there', async (kind) => {
  const one = places[kind];
  const order = await ask(one, [4, 100_00]);
  const { items: [item] } = await arrive(order, 7);
  expect(await send({ type: 'consumption', location_id: one.place, quantity: '3' })).toBe(201);
  await move(one.place, warehouse, 4);
  expect(await net(one)).toBe(0);
  await resolve(order, item!);
  expect(await net(one)).toBe(3 * paid[kind]);
});

test.each(kinds)('in a %s project, what fits in the order again after voiding and had already left costs nothing', async (kind) => {
  const one = places[kind];
  const order = await ask(one, [10, 100_00]);
  const wrong = await arrive(order, 10);
  await arrive(order, 10);
  await move(one.place, warehouse, 10);
  await annul(order, wrong);
  expect(await net(one)).toBe(0);
});

test.each(kinds)('a %s project ends without cost when the material leaves while its excess is confirmed', async (kind) => {
  const one = places[kind];
  const order = await ask(one, [4, 100_00]);
  const { items: [item] } = await arrive(order, 7);
  const [left, { status }] = await Promise.all([send(transfer(one.place, warehouse, 7)), resolve(order, item!)]);
  expect([left, status, await net(one)]).toEqual([201, 200, 0]);
});

test.each(kinds)('a delivery of a %s project that came after its material left can be voided too', async (kind) => {
  const one = places[kind];
  await move(one.place, warehouse, 3);
  const order = await ask(one, [2, 100_00], [2, 100_00]);
  const delivery = await arrive(order, 2, 2);
  expect(await net(one)).toBe(paid[kind]);
  await annul(order, delivery);
  expect(await net(one)).toBe(0);
  expect((await run(sql`select sum(amount_cents)::int as cents from cost_entries where project_id = ${one.project} group by budget_category_id`))).toEqual([{ cents: 0 }]);
});

const costs = (cents: number) => run(sql`update materials set last_cost_cents = ${cents}, last_subtotal_cents = ${cents}, last_total_cents = ${cents} * 1.16 where id = ${pipe}`);
const other = async () => {
  const project = randomUUID();
  await run(sql`insert into projects (id, organization_id, created_by, client_id, name, location, contract_cents, tax_kind, tax_rate, start_date, execution_days) select ${project}, organization_id, 'user', client_id, 'Otra', location, 100, 'general', 0.16, start_date, 30 from projects where id = ${company.project}`);
  return { project, place: (await run(sql`select id from inventory_locations where project_id = ${project}`))[0]!.id as string };
};

test.each([['exempt', 50_00, 0], ['exempt', 100_00, 0], ['general', 100_00, 0]] as const)('a %s project with a last cost of %i gives what it confirmed late at its price without VAT', async (kind, last, stays) => {
  const [one, to] = [places[kind], await other()];
  const order = await ask(one, [4, 100_00]);
  const { items: [item] } = await arrive(order, 7);
  await costs(last);
  await move(one.place, warehouse, 5);
  await resolve(order, item!);
  expect(await net(one)).toBe(2 * paid[kind] + stays);
  await move(one.place, to.place, 2);
  expect([await net(one), await net(to)]).toEqual([stays, 200_00]);
});

test.each([['exempt', 402_00 * 1.16, 402_00]] as const)('the two lines of a %s project that are confirmed late, one after the other', async (kind, holds, receives) => {
  const [one, to] = [places[kind], await other()];
  const order = await ask(one, [4, 245_44], [4, 156_56]);
  const { items } = await arrive(order, 6, 5);
  const lines = await run(sql`select i.id from reception_items i join purchase_order_items o on o.id = i.order_item_id where i.id in (${items[0]!.id}, ${items[1]!.id}) order by o.position`);
  await move(one.place, warehouse, 9);
  for (const { id } of lines) expect((await resolve(order, { id: id as string })).status).toBe(200);
  expect(await net(one)).toBe(Math.round(holds));
  await move(one.place, to.place, 2);
  expect([await net(one), await net(to)]).toEqual([0, receives]);
});
