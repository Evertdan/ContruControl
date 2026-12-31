import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { POST as CANCEL } from '@/app/api/payables/[id]/payments/[paymentId]/cancel/route';
import { POST as PAY } from '@/app/api/payables/[id]/payments/route';
import { GET as ACCOUNT } from '@/app/api/payables/[id]/route';
import { GET as REPORT } from '@/app/api/projects/[id]/budget-report/route';
import { GET as SUMMARY } from '@/app/api/projects/[id]/summary/route';
import { POST as RESOLVE } from '@/app/api/purchase-orders/[id]/excess/route';
import { POST as RECEIVE } from '@/app/api/purchase-orders/[id]/receptions/route';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { currentIdentity } from '@/lib/server/session';
import { createCompany, signIn } from './fixtures';

vi.mock('@/lib/server/session', () => ({ currentIdentity: vi.fn(async () => null) }));

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
let company: Awaited<ReturnType<typeof createCompany>>;
beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  vi.stubEnv('DATABASE_URL', url);
});
beforeEach(async () => {
  company = await createCompany(db);
  vi.mocked(currentIdentity).mockResolvedValue(await signIn(company, 'admin', [company.project]));
});
afterAll(() => db.$client.end());

const run = async (query: ReturnType<typeof sql>) => (await company.run((tx) => tx.execute(query))).rows;
async function add(table: string, fields: Record<string, unknown>): Promise<string> {
  const id = randomUUID();
  const all = Object.entries({ id, organization_id: company.id, created_by: 'user', ...fields });
  await run(sql`insert into ${sql.identifier(table)} (${sql.join(all.map(([name]) => sql.identifier(name)), sql`, `)}) values (${sql.join(all.map(([, value]) => sql`${value}`), sql`, `)})`);
  return id;
}
async function ask<P>(route: (request: Request, context: { params: Promise<P> }) => Promise<Response>, params: P, body?: object) {
  const answer = await route(new Request('https://app.test/', body && { method: 'POST', body: JSON.stringify(body) }), { params: Promise.resolve(params) });
  return { status: answer.status, body: await answer.json() };
}

type Line = [name: string | null, cents: number, arrives?: string];
/** An order that arrives complete, with the price of each line and its part of the budget. Answers its account. */
async function owe(lines: Line[], { place, exempt = false, fuel = [], waits = false }: { place?: string; exempt?: boolean; /** The positions of the lines of fuel. */ fuel?: number[]; waits?: boolean } = {}) {
  if (exempt) await run(sql`update projects set tax_kind = 'exempt', tax_rate = 0 where id = ${company.project}`);
  const [site] = await run(sql`select id from inventory_locations where project_id = ${company.project}`);
  const subtotal = lines.reduce((sum, [, cents]) => sum + cents, 0);
  const tax = Math.round(subtotal * 0.16);
  const supplier_id = await add('suppliers', { name: 'Concretos Hidalgo' });
  const order = await add('purchase_orders', { supplier_id, project_id: place ? null : company.project, location_id: place ?? site!.id, tax_rate: 0.16, status: 'approved', folio: 'PED-2026-0043', subtotal_cents: subtotal, tax_cents: tax, total_cents: subtotal + tax });
  const items: { order_item_id: string; ok_quantity: string }[] = [];
  const parts = new Map<string, string>();
  for (const [position, [name, cents, arrives = '1']] of lines.entries()) {
    if (name && !parts.has(name)) parts.set(name, await add('budget_categories', { project_id: company.project, name }));
    const product_id = await add('products', { supplier_id, name: `Producto ${position}`, unit: 'pza', current_price_cents: cents, is_fuel: fuel.includes(position) });
    items.push({ order_item_id: await add('purchase_order_items', { order_id: order, product_id, budget_category_id: name ? parts.get(name) : null, product_name: `Producto ${position}`, unit: 'pza', quantity: 1, unit_price_cents: cents, total_cents: cents, position }), ok_quantity: arrives });
  }
  const { status, body } = await ask(RECEIVE, { id: order }, { id: randomUUID(), received_at: '2026-01-10T16:00:00Z', accepts_excess: true, items });
  expect(status).toBe(201);
  const confirm = async () => {
    for (const item of body.reception.items.filter((one: { excess_quantity: string }) => one.excess_quantity !== '0')) expect((await ask(RESOLVE, { id: order }, { id: randomUUID(), reception_item_id: item.id, answer: 'arrived' })).status).toBe(200);
  };
  if (!waits) await confirm();
  return { ...((await run(sql`select id, total_cents::int as total, tax_cents::int as tax from payables`))[0] as { id: string; total: number; tax: number }), confirm };
}
const payment = (amount_cents: number, payment_method = 'cash', more = {}) => ({ id: randomUUID(), amount_cents, paid_on: '2026-01-20', payment_method, has_invoice: true, ...more });
const pay = (id: string, body: object) => ask(PAY, { id }, body);
const cancel = (id: string, paymentId: string) => ask(CANCEL, { id, paymentId }, { version: 1, reason: 'Rebotó' });
/** What the payments added to the project, by part of the budget. */
const added = async () => (await run(sql`select c.name, e.amount_cents::int as cents, e.source_type, e.category, e.occurred_on::text as day from cost_entries e left join budget_categories c on c.id = e.budget_category_id where e.source_type in ('transaction', 'reversal') order by e.created_at, c.name nulls last`));
const vat = async () => (await added()).reduce((sum, { cents }) => sum + Number(cents), 0);
const cost = async () => (await run(sql`select coalesce(sum(amount_cents), 0)::int as cents from cost_entries`))[0]!.cents;

test.each([
  ['more than $2,000 in cash', 2_000_00, 'cash', true, 320_00],
  ['exactly $2,000 in cash', 1_724_14, 'cash', true, 0],
  ['one cent more than $2,000 in cash', 1_724_15, 'cash', true, 275_86],
  ['by transfer with its invoice', 2_000_00, 'transfer', true, 0],
  ['by check with its invoice', 2_000_00, 'check', true, 0],
  ['by transfer without an invoice', 100_00, 'transfer', false, 16_00],
  ['little cash without an invoice', 100_00, 'cash', false, 16_00],
  ['more than $2,000 in cash without an invoice', 2_000_00, 'cash', false, 320_00],
  ['by transfer, from an old screen that does not ask', 2_000_00, 'transfer', undefined, 0],
  ['more than $2,000 in cash, from an old screen', 2_000_00, 'cash', undefined, 320_00],
])('paying an account adds the VAT that is not recovered: %s', async (_, subtotal, method, has_invoice, expected) => {
  const { id, total } = await owe([['Cimentación', subtotal]]);
  expect(await cost()).toBe(subtotal);
  expect((await pay(id, payment(total, method, { has_invoice }))).status).toBe(201);
  expect(await added()).toEqual(expected ? [{ name: 'Cimentación', cents: expected, source_type: 'transaction', category: 'materials', day: '2026-01-20' }] : []);
});

test('of an account paid in parts only the VAT of the ones in cash is added, to the cent', async () => {
  const { id, total, tax } = await owe([['Cimentación', 2_345_67]]);
  const parts: [number, string, object?][] = [[777_77, 'cash'], [501_01, 'transfer'], [333_33, 'transfer', { has_invoice: false }], [1, 'cash']];
  for (const [cents, method, more] of parts) expect((await pay(id, payment(cents, method, more))).status).toBe(201);
  expect((await pay(id, payment(total - 777_77 - 501_01 - 333_33 - 1))).body.status).toBe('paid');
  const [{ recovered }] = (await run(sql`select sum(tax_cents)::int as recovered from payable_payments where amount_cents = 50101`)) as [{ recovered: number }];
  expect(recovered).toBeGreaterThan(0);
  expect((await vat()) + recovered).toBe(tax);
});

test('an account paid in cash in many parts adds exactly its VAT', async () => {
  const { id, total, tax } = await owe([['Cimentación', 1_000_01], ['Muros', 999_99], [null, 333_34]]);
  for (let left = total; left > 0; left -= 333_33) expect((await pay(id, payment(Math.min(left, 333_33)))).status).toBe(201);
  expect(await cost()).toBe(total);
  expect(await vat()).toBe(tax);
});

test('the VAT goes to each part of the budget as its delivery did, also with what came over the order', async () => {
  const { id, total } = await owe([['Cimentación', 1_000_00, '2'], ['Muros', 500_00], [null, 250_00], ['Muros', 250_00]]);
  await pay(id, payment(total));
  expect(await added()).toMatchObject([['Cimentación', 320_00], ['Muros', 120_00], [null, 40_00]].map(([name, cents]) => ({ name, cents })));
  expect(await cost()).toBe(total);
});

test('an exempt project already has its VAT, and a warehouse charges no project', async () => {
  const place = await add('inventory_locations', { name: 'Bodega central', kind: 'warehouse' });
  const store = await owe([[null, 5_000_00]], { place });
  expect((await pay(store.id, payment(store.total, 'cash', { has_invoice: false }))).status).toBe(201);
  expect(await cost()).toBe(0);
  await run(sql`update payables set status = 'cancelled'`);
  company = await createCompany(db);
  vi.mocked(currentIdentity).mockResolvedValue(await signIn(company, 'admin', [company.project]));
  const { id, total } = await owe([['Cimentación', 5_000_00]], { exempt: true });
  expect(await cost()).toBe(total);
  expect((await pay(id, payment(total, 'cash', { has_invoice: false }))).status).toBe(201);
  expect(await cost()).toBe(total);
});

test('cancelling a payment gives its VAT back once, and paying again adds it again', async () => {
  const { id, total, tax } = await owe([['Cimentación', 1_500_00], ['Muros', 1_000_01]]);
  const first = payment(1_000_00);
  await pay(id, first);
  await pay(id, payment(500_00));
  const before = await vat();
  expect((await cancel(id, first.id)).status).toBe(200);
  expect((await cancel(id, first.id)).status).toBe(200);
  const back = (await added()).filter(({ source_type }) => source_type === 'reversal');
  expect(back).toHaveLength(2);
  expect(back.reduce((sum, { cents }) => sum + Number(cents), before)).toBe(await vat());
  expect((await pay(id, payment(total - 500_00))).body.status).toBe('paid');
  expect(await vat()).toBe(tax);
});

test('cancelling a payment that added nothing gives nothing back', async () => {
  const { id, total } = await owe([['Cimentación', 2_000_00]]);
  const one = payment(total, 'transfer');
  await pay(id, one);
  await cancel(id, one.id);
  expect(await added()).toEqual([]);
});

test('the same payment again adds nothing, and another answer about the invoice is another payment', async () => {
  const { id, total, tax } = await owe([['Cimentación', 2_000_00]]);
  const { has_invoice, ...unanswered } = payment(total, 'transfer');
  const body = { ...unanswered, has_invoice: !has_invoice };
  expect((await Promise.all([pay(id, body), pay(id, body)])).map(({ status }) => status).sort()).toEqual([200, 201]);
  expect((await pay(id, unanswered)).status).toBe(200);
  expect((await pay(id, { ...unanswered, has_invoice })).body.error.code).toBe('IDEMPOTENCY_CONFLICT');
  expect(await vat()).toBe(tax);
  expect(await run(sql`select has_invoice from transactions`)).toEqual([{ has_invoice: false }]);
});

test('two payments at the same time add exactly the VAT of the account', async () => {
  const { id, total, tax } = await owe([['Cimentación', 1_111_11], ['Muros', 1_234_56]]);
  const half = Math.floor(total / 2);
  expect((await Promise.all([pay(id, payment(half)), pay(id, payment(total - half))])).map(({ status }) => status)).toEqual([201, 201]);
  expect(await vat()).toBe(tax);
});

test('the project and its budget say the cost with that VAT, and what it is', async () => {
  const { id, total } = await owe([['Cimentación', 2_000_00]]);
  await pay(id, payment(total));
  expect((await ask(SUMMARY, { id: company.project })).body).toMatchObject({ spent_cents: 2_320_00, spent_by_category: [{ category: 'materials', amount_cents: 2_320_00 }] });
  const [{ line }] = (await run(sql`select id as line from budget_categories`)) as [{ line: string }];
  const { body } = await (async () => ({ body: await (await REPORT(new Request(`https://app.test/?line=${line}`), { params: Promise.resolve({ id: company.project }) })).json() }))();
  expect(body.line.spent_cents).toBe(2_320_00);
  expect(body.latest.map((one: Record<string, unknown>) => [one.description, one.amount_cents])).toEqual([['IVA del pago de PED-2026-0043 de Concretos Hidalgo', 320_00], ['Producto 0', 2_000_00]]);
});

const mark = (position: number, is_fuel: boolean) => run(sql`update products set is_fuel = ${is_fuel} where name = ${`Producto ${position}`}`);
const fuelOf = async (id: string) => (await ask(ACCOUNT, { id })).body.fuel_tax_cents;

test.each([
  ['only fuel, little cash', [0, 1], 'cash', true, [['Diésel', 80_00], ['Muros', 48_00]]],
  ['a part is fuel, little cash', [0], 'cash', true, [['Diésel', 80_00]]],
  ['a part is fuel, by transfer', [0], 'transfer', true, []],
  ['a part is fuel, by card', [0], 'debit_card', true, []],
  ['a part is fuel, without an invoice', [0], 'cash', false, [['Diésel', 80_00], ['Muros', 48_00]]],
  ['no fuel, little cash', [], 'cash', true, []],
] as const)('fuel in cash never recovers its VAT: %s', async (_, fuel, method, has_invoice, expected) => {
  const { id, total } = await owe([['Diésel', 500_00], ['Muros', 300_00]], { fuel: [...fuel] });
  expect(await fuelOf(id)).toBe(fuel.length === 2 ? 128_00 : fuel.length * 80_00);
  expect((await pay(id, payment(total, method, { has_invoice }))).status).toBe(201);
  expect((await added()).map(({ name, cents }) => [name, cents])).toEqual(expected);
});

test('over $2,000 in cash all the VAT is lost, and an exempt project adds nothing', async () => {
  const { id, total, tax } = await owe([['Diésel', 500_00], ['Muros', 1_500_00]], { fuel: [0] });
  await pay(id, payment(total));
  expect((await added()).map(({ name, cents }) => [name, cents])).toEqual([['Diésel', 80_00], ['Muros', 240_00]]);
  expect(await vat()).toBe(tax);
  company = await createCompany(db);
  vi.mocked(currentIdentity).mockResolvedValue(await signIn(company, 'admin', [company.project]));
  const exempt = await owe([['Diésel', 500_00]], { fuel: [0], exempt: true });
  await pay(exempt.id, payment(exempt.total));
  expect(await added()).toEqual([]);
});

test('fuel paid in many parts, with one cancelled and paid again, loses exactly its VAT', async () => {
  const { id, total } = await owe([['Diésel', 333_33], ['Muros', 777_77], [null, 100_01]], { fuel: [0, 2] });
  const fuel = await fuelOf(id);
  expect(fuel).toBe(Math.round((193_78 * 433_34) / 1_211_11));
  const parts = [7, 100_03, 3, 250_01, 1, 99_99].map((cents) => payment(cents));
  for (const one of parts) expect((await pay(id, one)).status).toBe(201);
  for (const one of [parts[1]!, parts[4]!]) await cancel(id, one.id);
  const twice = payment(50_05);
  expect((await Promise.all([pay(id, twice), pay(id, twice)])).map(({ status }) => status).sort()).toEqual([200, 201]);
  const left = total - 7 - 3 - 250_01 - 99_99 - 50_05;
  expect((await pay(id, payment(left))).body.status).toBe('paid');
  expect(await vat()).toBe(fuel);
});

test('of fuel paid with several methods only the part in cash is lost', async () => {
  const { id, total } = await owe([['Diésel', 500_00], ['Muros', 500_00]], { fuel: [0] });
  for (const [cents, method] of [[333_33, 'cash'], [444_44, 'transfer'], [total - 777_77, 'cash']] as const) await pay(id, payment(cents, method));
  const [{ kept }] = (await run(sql`select fuel_tax_cents::int as kept from payable_payments where payment_method = 'transfer'`)) as [{ kept: number }];
  expect(kept).toBeGreaterThan(0);
  expect((await vat()) + kept).toBe(80_00);
});

test('the mark of the day of each payment decides, and what is already paid does not change', async () => {
  const { id, total } = await owe([['Diésel', 500_00], ['Muros', 500_00]]);
  // Half of the account was paid before somebody said that it is fuel.
  await pay(id, payment(total / 2));
  expect(await vat()).toBe(0);
  await mark(0, true);
  const second = payment(total / 4);
  await pay(id, second);
  expect(await added()).toMatchObject([{ name: 'Diésel', cents: 20_00 }]);
  await mark(0, false);
  await pay(id, payment(total / 4));
  expect(await vat()).toBe(20_00);
  await cancel(id, second.id);
  expect(await vat()).toBe(0);
});

test('fuel that came over the order and is confirmed after a payment is lost when it is paid', async () => {
  const { id, total, confirm } = await owe([['Diésel', 200_00, '3'], ['Muros', 300_00]], { fuel: [0], waits: true });
  await pay(id, payment(total));
  expect(await vat()).toBe(32_00);
  await confirm();
  expect(await fuelOf(id)).toBe(96_00);
  await pay(id, payment(464_00));
  expect(await added()).toMatchObject([{ name: 'Diésel', cents: 32_00 }, { name: 'Diésel', cents: 64_00 }]);
});
