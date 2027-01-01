import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { GET as STOCK } from '@/app/api/inventory/stock/route';
import { POST as MOVE } from '@/app/api/inventory/movements/route';
import { POST as CANCEL } from '@/app/api/payables/[id]/payments/[paymentId]/cancel/route';
import { POST as PAY } from '@/app/api/payables/[id]/payments/route';
import { GET as MATERIAL } from '@/app/api/materials/[id]/route';
import { POST as CREATE } from '@/app/api/materials/route';
import { POST as RESOLVE } from '@/app/api/purchase-orders/[id]/excess/route';
import { POST as VOID } from '@/app/api/purchase-orders/[id]/receptions/[receptionId]/void/route';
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
async function ask(route: typeof RECEIVE | typeof MATERIAL | typeof CANCEL, id: string, body?: object, paymentId = '') {
  const answer = await route(new Request('https://app.test/', body && { method: 'POST', body: JSON.stringify(body) }), { params: Promise.resolve({ id, paymentId }) });
  return { status: answer.status, body: await answer.json() };
}
type Bought = { order: string; line: string; account: string };
/** What arrives of an order, and the line of that delivery. */
async function arrive({ order, line }: Pick<Bought, 'order' | 'line'>, quantity: string, at: string): Promise<{ id: string; reception: string }> {
  const { status, body } = await ask(RECEIVE, order, { id: randomUUID(), received_at: `2026-01-${at}:00:00.000Z`, accepts_excess: true, items: [{ order_item_id: line, ok_quantity: quantity }] });
  expect(status).toBe(201);
  return { id: body.reception.items[0].id, reception: body.reception.id };
}
const resolve = async ({ order }: Bought, item: { id: string }, answer: string) => expect((await ask(RESOLVE, order, { id: randomUUID(), reception_item_id: item.id, answer })).status).toBe(200);
/** An order that arrives whole. Without a project it goes to the warehouse. */
async function buy(quantity: string, price: number, { rate = 0.16, to, day = '10', arrives = quantity }: { rate?: number; to?: Place; day?: string; arrives?: string } = {}): Promise<Bought & { item: { id: string; reception: string } }> {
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

test('an exempt project gets back what it was charged, and who receives it pays the total or the subtotal', async () => {
  await buy('10', 185_00);
  await move(warehouse, exempt.place, '10');
  await buy('10', 200_00, { day: '11' });
  await move(exempt.place, warehouse, '2');
  await move(exempt.place, other.place, '3');
  await move(exempt.place, taxed.place, '5');
  expect(await costs(exempt)).toEqual([2_146_00, -429_20, -643_80, -1_073_00]);
  expect([await costs(other), await costs(taxed)]).toEqual([[643_80], [925_00]]);
  // A project that charges VAT gets back the last cost, up to what it still has charged, and the exempt one pays the VAT.
  await move(taxed.place, other.place, '5');
  expect([await costs(other), await costs(taxed)]).toEqual([[643_80, 1_160_00], [925_00, -925_00]]);
});

test('what an exempt project received from a supplier also comes back whole', async () => {
  await buy('10', 185_00, { to: exempt });
  await move(exempt.place, warehouse, '10');
  expect(await costs(exempt)).toEqual([2_146_00, -2_146_00]);
});

test('a delivery that is voided does not change what the other one gives back', async () => {
  const direct = await buy('10', 185_00, { to: exempt });
  await resolve(direct, await arrive(direct, '10', '10T17'), 'duplicate');
  await buy('1', 200_00, { day: '11' });
  await move(exempt.place, taxed.place, '10');
  expect([(await costs(exempt)).reduce<number>((sum, cents) => sum + Number(cents), 0), await costs(taxed)]).toEqual([0, [1_850_00]]);
  // In a warehouse nobody is charged, and what stays keeps its VAT.
  const stored = await buy('4', 100_00, { day: '12' });
  await resolve(stored, await arrive(stored, '4', '12T17'), 'duplicate');
  await move(warehouse, other.place, '4');
  expect(await costs(other)).toEqual([464_00]);
});

const annul = async ({ order }: Pick<Bought, 'order'>, { reception }: { reception: string }) => {
  const answer = await VOID(new Request('https://app.test/', { method: 'POST', body: JSON.stringify({ reason: 'Precio equivocado' }) }), { params: Promise.resolve({ id: order, receptionId: reception }) });
  expect(answer.status).toBe(200);
};
const spent = async (place: Place) => (await costs(place)).reduce<number>((sum, cents) => sum + Number(cents), 0);

test('any delivery that is voided gives back its VAT, and the material costs what the last good one says', async () => {
  const direct = await buy('10', 185_00, { to: exempt });
  await annul(direct, direct.item);
  expect(await costs(exempt)).toEqual([2_146_00, -2_146_00]);
  await buy('10', 200_00, { day: '11' });
  const last = await buy('10', 300_00, { day: '12', rate: 0.08 });
  await annul(last, last.item);
  await move(warehouse, other.place, '1');
  expect(await costs(other)).toEqual([232_00]);
});

test.each(['general', 'exempt'])('a %s project never gives back more than what it is still charged for the material', async (kind) => {
  const to = kind === 'exempt' ? exempt : taxed;
  const first = await buy('10', 185_00, { to });
  const last = await buy('10', 200_00, { to, day: '11' });
  await move(to.place, warehouse, '10');
  await Promise.all([annul(last, last.item), annul(last, last.item)]);
  expect(await spent(to)).toBe(0);
  expect(await run(sql`select status from payables order by created_at`)).toEqual([{ status: 'open' }, { status: 'cancelled' }]);
  // What is in the warehouse stays, at the cost of the good delivery.
  expect([await run(sql`select trim_scale(quantity)::text as quantity from material_stock where location_id = ${warehouse}`), await value()]).toEqual([[{ quantity: '10' }], 1_850_00]);
  // What was not given back is remembered: what comes and leaves later adds up to nothing.
  await buy('10', 185_00, { to, day: '12' });
  await move(to.place, warehouse, '10');
  expect(await spent(to)).toBe(0);
  await annul(first, first.item);
  expect(await spent(to)).toBe(0);
});

test('two deliveries voided at once after their material left, and one that was used, leave no cost', async () => {
  const both = [await buy('10', 185_00, { to: exempt }), await buy('10', 200_00, { to: exempt, day: '11' })];
  await move(exempt.place, warehouse, '10');
  await Promise.all(both.map((one) => annul(one, one.item)));
  expect(await spent(exempt)).toBe(0);
  const used = await buy('10', 185_00, { to: other });
  await add('stock_movements', { material_id: cement, type: 'consumption', from_location_id: other.place, quantity: 10, occurred_on: '2026-01-12' });
  await annul(used, used.item);
  expect(await costs(other)).toEqual([2_146_00, -2_146_00]);
});

test('a repeated delivery gives back the same way what was charged and already left', async () => {
  const good = await buy('50', 185_00, { to: exempt, arrives: '30' });
  const twice = await arrive(good, '30', '10T17');
  await move(exempt.place, warehouse, '40');
  await resolve(good, twice, 'duplicate');
  expect(await spent(exempt)).toBe(0);
});

test('several lines of one material share what is left to the cent, and its fuel goes back whole', async () => {
  await buy('1', 100_01, { to: taxed });
  const diesel = await add('materials', { name: 'Diésel', unit: 'l' });
  const order = await add('purchase_orders', { supplier_id, project_id: taxed.project, location_id: taxed.place, tax_rate: 0.16, status: 'approved', folio: 'PED-1', subtotal_cents: 833_30, tax_cents: 133_33, total_cents: 966_63 });
  const items: { order_item_id: string; ok_quantity: string }[] = [];
  for (const [position, [material_id, quantity, price]] of ([[cement, 3, 33_33], [cement, 7, 33_33], [diesel, 10, 50_00]] as const).entries()) {
    const product_id = await add('products', { supplier_id, material_id, name: 'Producto', unit: 'pza', current_price_cents: price, is_fuel: material_id === diesel });
    const budget_category_id = await add('budget_categories', { project_id: taxed.project, name: `Partida ${position}` });
    items.push({ order_item_id: await add('purchase_order_items', { order_id: order, product_id, budget_category_id, product_name: 'Producto', unit: 'pza', quantity, unit_price_cents: price, total_cents: quantity * price, position }), ok_quantity: String(quantity) });
  }
  const { body } = await ask(RECEIVE, order, { id: randomUUID(), received_at: '2026-01-11T16:00:00.000Z', items });
  const [{ id: account }] = (await run(sql`select id from payables where reception_id = ${body.reception.id}`)) as [{ id: string }];
  await cancel(account, (await pay(account, 'cash', { amount: 580_00 })).id);
  await move(taxed.place, warehouse, '10');
  await annul({ order }, { reception: body.reception.id });
  expect(await run(sql`select c.name, e.amount_cents::int as cents from cost_entries e join budget_categories c on c.id = e.budget_category_id where e.source_type = 'reversal' and e.source_id in (select id from reception_items) order by c.name`)).toEqual([{ name: 'Partida 0', cents: -30_00 }, { name: 'Partida 1', cents: -70_01 }, { name: 'Partida 2', cents: -500_00 }]);
  expect(await spent(taxed)).toBe(0);
});

test('what was in the stock before this rule is charged as before, and given back the same', async () => {
  await run(sql`update materials set last_cost_cents = 18500 where id = ${cement}`);
  await add('stock_movements', { material_id: cement, type: 'adjustment', to_location_id: warehouse, quantity: '20', occurred_on: '2026-01-02', reason: 'Conteo' });
  await move(warehouse, exempt.place, '10');
  expect(await run(sql`select subtotal_cents, total_cents from stock_movements where type = 'transfer'`)).toEqual([{ subtotal_cents: null, total_cents: null }]);
  await buy('1', 200_00);
  await move(exempt.place, warehouse, '4');
  await move(exempt.place, other.place, '6');
  expect([await costs(exempt), await costs(other)]).toEqual([[1_850_00, -740_00, -1_110_00], [1_110_00]]);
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

test('what was already in the costs of an exempt project leaves with the VAT that its cost had', async () => {
  const { id } = await start({ location_id: exempt.place, is_in_costs: true, is_tax_included: true });
  await move(exempt.place, taxed.place, '10', { material_id: id });
  expect([await costs(exempt), await costs(taxed)]).toEqual([[-1_000_00], [862_07]]);
});

test('a movement that is sent again, or late from a phone, counts once', async () => {
  await buy('20', 185_00);
  const admin = await getAuthContext(await signIn(company, 'admin'));
  const [there, back] = [transfer(warehouse, exempt.place, '10', { occurred_on: '2026-01-15' }), transfer(exempt.place, warehouse, '10', { occurred_on: '2026-01-14' })];
  for (const one of [there, there, back, back]) await moveCaptured(admin, one, db);
  expect(await costs(exempt)).toEqual([2_146_00, -2_146_00]);
  // It left before its arrival was saved: nothing goes back until it arrives.
  await moveCaptured(admin, transfer(other.place, warehouse, '5', { occurred_on: '2026-01-16' }), db);
  expect(await costs(other)).toEqual([]);
  await moveCaptured(admin, transfer(warehouse, other.place, '5', { occurred_on: '2026-01-15' }), db);
  expect(await costs(other)).toEqual([1_073_00, -1_073_00]);
});

test('two movements at the same time never give back more than was charged', async () => {
  await buy('3', 33_33);
  await move(warehouse, exempt.place, '3');
  await buy('1', 90_00, { day: '11' });
  const one = transfer(exempt.place, warehouse, '1');
  expect((await Promise.all([send(one), send(one), send(transfer(exempt.place, other.place, '1')), send(transfer(exempt.place, taxed.place, '1'))])).map(({ status }) => status).sort()).toEqual([200, 201, 201, 201]);
  expect((await costs(exempt)).reduce<number>((sum, cents) => sum + Number(cents), 0)).toBe(0);
});

const net = async (one: Place) => (await costs(one)).reduce<number>((sum, cents) => sum + Number(cents), 0);

test('a delivery that is saved late with an earlier day changes nothing that was already given back', async () => {
  await buy('10', 185_00, { to: exempt, day: '01' });
  await move(exempt.place, warehouse, '5', { occurred_on: '2026-01-15' });
  await buy('10', 100_00, { to: exempt, day: '12' });
  await move(exempt.place, warehouse, '15', { occurred_on: '2026-01-16' });
  expect(await costs(exempt)).toEqual([2_146_00, -1_073_00, 1_160_00, -2_233_00]);
});

test('an exempt project that used a delivery gets back the price of the next one', async () => {
  await buy('10', 185_00, { to: exempt, day: '10' });
  await send({ id: randomUUID(), type: 'consumption', material_id: cement, location_id: exempt.place, quantity: '10' });
  await buy('10', 100_00, { to: exempt, day: '12' });
  await move(exempt.place, warehouse, '10');
  expect(await costs(exempt)).toEqual([2_146_00, 1_160_00, -1_160_00]);
});

test('a count that is corrected does not change what is given back', async () => {
  await buy('10', 185_00, { to: exempt, day: '01' });
  for (const counted_quantity of ['8', '10']) expect((await send({ id: randomUUID(), type: 'adjustment', material_id: cement, location_id: exempt.place, counted_quantity, reason: 'Conteo' })).status).toBe(201);
  await buy('1', 100_00, { day: '12' });
  await move(exempt.place, warehouse, '10');
  expect(await net(exempt)).toBe(0);
  // Something that was found, and that nobody paid for, takes no cost from the project.
  await move(exempt.place, warehouse, '1');
  expect(await net(exempt)).toBe(0);
});

async function pay(account: string, payment_method: string, more: { amount?: number; has_invoice?: boolean; id?: string } = {}) {
  const { amount, has_invoice = true, id = randomUUID() } = more;
  const [{ pending }] = (await run(sql`select (total_cents - paid_cents)::int as pending from payables where id = ${account}`)) as [{ pending: number }];
  const { status } = await ask(PAY, account, { id, amount_cents: amount ?? pending, paid_on: '2026-01-20', payment_method, has_invoice });
  return { id, status };
}
const cancel = async (account: string, id: string) => expect((await ask(CANCEL, account, { version: 1, reason: 'Rebotó' }, id)).status).toBe(200);
/** What one more unit costs now to a project that charges VAT and to an exempt one. */
async function unit() {
  await move(warehouse, taxed.place, '1');
  await move(warehouse, other.place, '1');
  return [(await costs(taxed)).at(-1), (await costs(other)).at(-1)];
}

test.each([
  ['in cash', 'cash', true, 214_60], ['without an invoice', 'transfer', false, 214_60], ['by transfer', 'transfer', true, 185_00],
])('a delivery to the warehouse that is paid %s', async (_, method, has_invoice, expected) => {
  const { account } = await buy('10', 185_00);
  const { id, status } = await pay(account, method, { has_invoice });
  expect([status, (await pay(account, method, { has_invoice, id, amount: 2_146_00 })).status]).toEqual([201, 200]);
  expect(await unit()).toEqual([expected, 214_60]);
  expect(await value()).toBe(10 * expected);
  await cancel(account, id);
  await cancel(account, id);
  expect(await unit()).toEqual([185_00, 214_60]);
  expect(await costs(exempt)).toEqual([]);
});

test('little cash with an invoice loses nothing, and in parts only the ones in cash of a bigger account', async () => {
  await pay((await buy('10', 100_00)).account, 'cash');
  expect(await unit()).toEqual([100_00, 116_00]);
  const { account } = await buy('1000', 1_55_00, { day: '11' });
  const half = 89_900_00;
  const first = await pay(account, 'cash', { amount: half });
  await pay(account, 'transfer', { amount: half / 2 });
  expect(await unit()).toEqual([167_40, 179_80]);
  await pay(account, 'cash');
  expect(await unit()).toEqual([173_60, 179_80]);
  await cancel(account, first.id);
  expect(await unit()).toEqual([161_20, 179_80]);
});

test('what is confirmed after the payment changes neither the price nor what cancelling gives back', async () => {
  const bought = await buy('10', 1_000_00, { arrives: '12' });
  const { id } = await pay(bought.account, 'cash');
  expect(await unit()).toEqual([1_160_00, 1_160_00]);
  await resolve(bought, bought.item, 'arrived');
  // $1,600 of the $1,920 of VAT are lost.
  expect(await unit()).toEqual([1_133_33, 1_160_00]);
  await cancel(bought.account, id);
  expect(await unit()).toEqual([1_000_00, 1_160_00]);
});

test('a delivery that was registered twice and voided does not hide what the good one lost', async () => {
  const good = await buy('10', 185_00);
  await resolve(good, await arrive(good, '10', '12T16'), 'duplicate');
  const { id } = await pay(good.account, 'cash');
  expect(await unit()).toEqual([214_60, 214_60]);
  await cancel(good.account, id);
  await pay(good.account, 'cash');
  // Also when it is voided after the payment.
  await resolve(good, await arrive(good, '10', '13T16'), 'duplicate');
  expect(await unit()).toEqual([214_60, 214_60]);
});

test('a payment changes neither a cost that a later delivery left nor one without VAT data', async () => {
  const first = await buy('20', 185_00);
  await buy('10', 200_00, { day: '11' });
  await pay(first.account, 'cash');
  expect(await unit()).toEqual([200_00, 232_00]);
  // Delivered straight to a project, the VAT is charged to it and the material keeps its cost.
  await pay((await buy('20', 100_00, { day: '12', to: taxed })).account, 'cash');
  expect(await unit()).toEqual([100_00, 116_00]);
  const old = await buy('20', 150_00, { day: '13' });
  await run(sql`update materials set last_subtotal_cents = null, last_total_cents = null where id = ${cement}`);
  await pay(old.account, 'cash');
  expect(await unit()).toEqual([150_00, 150_00]);
});

test('what is lost only because it is fuel raises the cost of the fuel and of nothing else that came with it', async () => {
  const diesel = await add('materials', { name: 'Diésel', unit: 'L' });
  const order = await add('purchase_orders', { supplier_id, location_id: warehouse, tax_rate: 0.16, status: 'approved', folio: 'PED-1', subtotal_cents: 1_000_00, tax_cents: 160_00, total_cents: 1_160_00 });
  const items: { order_item_id: string; ok_quantity: string }[] = [];
  for (const [position, material_id] of [diesel, cement].entries()) {
    const product_id = await add('products', { supplier_id, material_id, name: 'Producto', unit: 'pza', current_price_cents: 50_00, is_fuel: material_id === diesel });
    items.push({ order_item_id: await add('purchase_order_items', { order_id: order, product_id, product_name: 'Producto', unit: 'pza', quantity: 10, unit_price_cents: 50_00, total_cents: 500_00, position }), ok_quantity: '10' });
  }
  expect((await ask(RECEIVE, order, { id: randomUUID(), received_at: '2026-01-10T16:00:00.000Z', items })).status).toBe(201);
  const account = (await run(sql`select id from payables`))[0]!.id as string;
  const each = async () => (await run(sql`select last_subtotal_cents::float8 as cents from materials order by name`)).map(({ cents }) => cents);
  const cash = await pay(account, 'cash', { amount: 580_00 });
  // Cement and diesel, with half of the VAT of the diesel.
  expect(await each()).toEqual([50_00, 54_00]);
  // What was paid keeps the mark that it had.
  await run(sql`update products set is_fuel = false`);
  const rest = await pay(account, 'transfer');
  await cancel(account, rest.id);
  expect(await each()).toEqual([50_00, 54_00]);
  await cancel(account, cash.id);
  expect(await each()).toEqual([50_00, 50_00]);
  await run(sql`update products set is_fuel = true where material_id = ${diesel}`);
  await pay(account, 'transfer', { has_invoice: false });
  expect(await each()).toEqual([58_00, 58_00]);
});
