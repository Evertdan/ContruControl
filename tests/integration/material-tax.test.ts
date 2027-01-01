import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { GET as STOCK } from '@/app/api/inventory/stock/route';
import { POST as MOVE } from '@/app/api/inventory/movements/route';
import { GET as MATERIAL } from '@/app/api/materials/[id]/route';
import { POST as CREATE } from '@/app/api/materials/route';
import { POST as RECEIVE } from '@/app/api/purchase-orders/[id]/receptions/route';
import { getAuthContext } from '@/core/access/application/get-auth-context';
import { moveCaptured } from '@/core/inventory/application/move';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { currentIdentity } from '@/lib/server/session';
import { createCompany, signIn } from './fixtures';

vi.mock('@/lib/server/session', () => ({ currentIdentity: vi.fn(async () => null) }));

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
type Place = { project: string; place: string };
let company: Awaited<ReturnType<typeof createCompany>>;
let [warehouse, cement, supplier_id] = ['', '', ''];
let [taxed, exempt, other] = [] as unknown as [Place, Place, Place];
beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  vi.stubEnv('DATABASE_URL', url);
});
beforeEach(async () => {
  company = await createCompany(db);
  taxed = { project: company.project, place: await placeOf(company.project) };
  [exempt, other] = [await exemptProject('Casa exenta'), await exemptProject('Otra exenta')];
  warehouse = await add('inventory_locations', { name: 'Bodega central', kind: 'warehouse' });
  cement = await add('materials', { name: 'Cemento', unit: 'bulto' });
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
const placeOf = async (project: string) => (await run(sql`select id from inventory_locations where project_id = ${project}`))[0]!.id as string;
async function exemptProject(name: string): Promise<Place> {
  const project = randomUUID();
  await run(sql`insert into projects (id, organization_id, created_by, client_id, name, location, contract_cents, tax_kind, tax_rate, start_date, execution_days) select ${project}, organization_id, 'user', client_id, ${name}, location, 100, 'exempt', 0, start_date, 30 from projects where id = ${company.project}`);
  return { project, place: await placeOf(project) };
}
async function ask(route: typeof RECEIVE | typeof MATERIAL, id: string, body?: object) {
  const answer = await route(new Request('https://app.test/', body && { method: 'POST', body: JSON.stringify(body) }), { params: Promise.resolve({ id }) });
  return { status: answer.status, body: await answer.json() };
}
type Bought = { order: string; line: string; account: string };
/** What arrives of an order, and the line of that delivery. */
async function arrive({ order, line }: Pick<Bought, 'order' | 'line'>, quantity: string, at: string): Promise<{ id: string; reception: string }> {
  const { status, body } = await ask(RECEIVE, order, { id: randomUUID(), received_at: `2026-01-${at}:00:00.000Z`, accepts_excess: true, items: [{ order_item_id: line, ok_quantity: quantity }] });
  expect(status).toBe(201);
  return { id: body.reception.items[0].id, reception: body.reception.id };
}
/** An order that arrives whole. Without a project it goes to the warehouse. */
async function buy(quantity: string, price: number, { rate = 0.16, to, day = '10', arrives = quantity }: { rate?: number; to?: Place; day?: string; arrives?: string } = {}): Promise<Bought & { item: { id: string } }> {
  const total = Math.round(Number(quantity) * price);
  const product_id = await add('products', { supplier_id, material_id: cement, name: 'Cemento', unit: 'bulto', current_price_cents: price });
  const order = await add('purchase_orders', { supplier_id, project_id: to?.project ?? null, location_id: to?.place ?? warehouse, tax_rate: rate, status: 'approved', folio: `PED-${randomUUID()}`, subtotal_cents: total, tax_cents: Math.round(total * rate), total_cents: total + Math.round(total * rate) });
  const line = await add('purchase_order_items', { order_id: order, product_id, product_name: 'Cemento', unit: 'bulto', quantity, unit_price_cents: price, total_cents: total });
  const item = await arrive({ order, line }, arrives, `${day}T16`);
  return { order, line, item, account: (await run(sql`select id from payables where reception_id = ${item.reception}`))[0]!.id as string };
}
const transfer = (from: string, to: string, quantity: string, more = {}) => ({ id: randomUUID(), type: 'transfer', material_id: cement, from_location_id: from, to_location_id: to, quantity, carried_by: 'Luis', ...more });
async function send(body: object) {
  const answer = await MOVE(new Request('https://app.test/', { method: 'POST', body: JSON.stringify(body) }));
  return { status: answer.status, body: await answer.json() };
}
const move = async (...args: Parameters<typeof transfer>) => expect((await send(transfer(...args))).status).toBe(201);
/** What each movement charged to a project, in the order in which they were saved. */
const costs = async ({ project }: Place) => (await run(sql`select amount_cents::int as cents from cost_entries where project_id = ${project} order by created_at, amount_cents`)).map(({ cents }) => cents);
const value = async () => (await (await STOCK(new Request('https://app.test/'))).json()).data[0].value_cents;
const start = async (more: object, id: string = randomUUID()) => {
  const answer = await CREATE(new Request('https://app.test/', { method: 'POST', body: JSON.stringify({ id, name: `Material ${id}`, unit: 'pza', start: { location_id: warehouse, quantity: '10', unit_cost_cents: 100_00, ...more } }) }));
  return { id, status: answer.status, body: await answer.json() };
};

test('what leaves the warehouse is charged with its VAT to an exempt project, and without it to one that charges VAT', async () => {
  await buy('30', 185_00);
  await move(warehouse, exempt.place, '10');
  await move(warehouse, taxed.place, '10');
  expect([await costs(exempt), await costs(taxed)]).toEqual([[2_146_00], [1_850_00]]);
  expect(await run(sql`select unit_cost_cents::int as unit, subtotal_cents::int as subtotal, total_cents::int as total from stock_movements where type = 'transfer'`)).toEqual(Array(2).fill({ unit: 185_00, subtotal: 1_850_00, total: 2_146_00 }));
  // What there is is still worth its cost without the VAT that is recovered, and nobody receives the new data.
  expect(await value()).toBe(30 * 185_00);
  expect(Object.keys((await ask(MATERIAL, cement)).body).sort()).toEqual(['archived_at', 'category', 'id', 'last_cost_cents', 'name', 'photos', 'unit', 'version']);
});

test('several purchases with other costs and other VAT are charged to the cent', async () => {
  await buy('1000', 1_55);
  await move(warehouse, exempt.place, '333');
  await move(warehouse, taxed.place, '333');
  await buy('3', 99_99, { rate: 0.08, day: '11' });
  await move(warehouse, exempt.place, '3');
  await buy('5', 7_77, { rate: 0, day: '12' });
  await move(warehouse, exempt.place, '2.5');
  // One that arrives late from a phone does not replace a newer cost, nor its VAT.
  await buy('5', 500_00, { day: '09' });
  await move(warehouse, exempt.place, '1');
  expect(await costs(exempt)).toEqual([598_73, 323_97, 19_43, 7_77]);
  expect(await costs(taxed)).toEqual([516_15]);
});

test('the initial stock is charged as the person says that its cost was written', async () => {
  for (const [is_tax_included, total, subtotal] of [[true, 1_000_00, 862_07], [false, 1_160_00, 1_000_00], [null, 1_000_00, 1_000_00]] as const) {
    const more = is_tax_included === null ? {} : { is_tax_included };
    const { id, status } = await start({ quantity: '20', ...more });
    expect([status, (await start({ quantity: '20', ...more }, id)).status]).toEqual([201, 200]);
    if (is_tax_included !== null) expect((await start({ quantity: '20', is_tax_included: !is_tax_included }, id)).status).toBe(409);
    await move(warehouse, exempt.place, '10', { material_id: id });
    await move(warehouse, taxed.place, '10', { material_id: id });
    expect([(await costs(exempt)).at(-1), (await costs(taxed)).at(-1)]).toEqual([total, subtotal]);
    // What a project already had, and is not in its costs.
    expect((await start({ ...more, location_id: exempt.place, is_in_costs: false })).status).toBe(201);
    expect((await start({ ...more, location_id: taxed.place, is_in_costs: false })).status).toBe(201);
    expect([(await costs(exempt)).at(-1), (await costs(taxed)).at(-1)]).toEqual([total, subtotal]);
  }
  // Without any left, the answer stays with the cost. Without a rate, both answers say the same.
  const none = { quantity: '0', minimum_quantity: '5', is_tax_included: true };
  const { id } = await start(none);
  expect([(await start(none, id)).status, (await start({ ...none, is_tax_included: false }, id)).status]).toEqual([200, 409]);
  await company.run((tx) => tx.execute(sql`update organizations set tax_rate = 0 where id = ${company.id}`));
  expect((await start(none, (await start(none)).id)).status).toBe(200);
});

test('a movement that is sent again, or late from a phone, counts once', async () => {
  await buy('20', 185_00);
  const admin = await getAuthContext(await signIn(company, 'admin'));
  const [there, back] = [transfer(warehouse, exempt.place, '10', { occurred_on: '2026-01-15' }), transfer(exempt.place, warehouse, '10', { occurred_on: '2026-01-14' })];
  for (const one of [there, there, back, back]) await moveCaptured(admin, one, db);
  expect(await costs(exempt)).toEqual([2_146_00, -2_146_00]);
  // It left before its arrival was saved: at the last cost, and what arrives is charged whole.
  await moveCaptured(admin, transfer(other.place, warehouse, '5', { occurred_on: '2026-01-16' }), db);
  await moveCaptured(admin, transfer(warehouse, other.place, '5', { occurred_on: '2026-01-15' }), db);
  expect(await costs(other)).toEqual([-1_073_00, 1_073_00]);
});
