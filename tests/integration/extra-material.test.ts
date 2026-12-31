import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { POST as UNPAY } from '@/app/api/payables/[id]/payments/[paymentId]/cancel/route';
import { POST as PAY } from '@/app/api/payables/[id]/payments/route';
import { POST as CANCEL } from '@/app/api/purchase-orders/[id]/cancel/route';
import { POST as CLOSE } from '@/app/api/purchase-orders/[id]/close/route';
import { POST as RESOLVE } from '@/app/api/purchase-orders/[id]/excess/route';
import { POST as VOID } from '@/app/api/purchase-orders/[id]/receptions/[receptionId]/void/route';
import { POST as RECEIVE } from '@/app/api/purchase-orders/[id]/receptions/route';
import { POST as REOPEN } from '@/app/api/purchase-orders/[id]/reopen/route';
import { GET as READ } from '@/app/api/purchase-orders/[id]/route';
import type { Role } from '@/core/shared/permissions';
import { applyMigrations } from '@/db/apply-migrations';
import { lineCosts, linesMoney } from '@/db/budget';
import { createDatabase } from '@/db/client';
import { projectMoney } from '@/db/finance';
import { projectResults } from '@/db/reports';
import { readKnownMaterials } from '@/db/stock';
import { currentIdentity } from '@/lib/server/session';
import { createCompany, signIn } from './fixtures';

vi.mock('@/lib/server/session', () => ({ currentIdentity: vi.fn(async () => null) }));

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
let company: Awaited<ReturnType<typeof createCompany>>;
let [order, site, cement, cementLine, gravelLine, me] = ['', '', '', '', '', ''];
beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  vi.stubEnv('DATABASE_URL', url);
});
/** 50 bags of cement at $185 and 5 m³ of gravel at $450: $13,340 with VAT. A manager approves up to $20,000. */
beforeEach(async () => {
  company = await createCompany(db);
  site = (await run(sql`select id from inventory_locations where project_id = ${company.project}`))[0]!.id as string;
  const supplier_id = await add('suppliers', { name: 'Materiales del Centro' });
  const budget_category_id = await add('budget_categories', { project_id: company.project, name: 'Cimentación' });
  order = await add('purchase_orders', { supplier_id, project_id: company.project, location_id: site, tax_rate: 0.16, status: 'approved', folio: 'PED-2026-0001', subtotal_cents: 11_500_00, tax_cents: 1_840_00, total_cents: 13_340_00 });
  const line = async (name: string, unit: string, quantity: number, price: number, position: number) => {
    const material_id = await add('materials', { name, unit });
    const product_id = await add('products', { supplier_id, material_id, name, unit, current_price_cents: price });
    return [material_id, await add('purchase_order_items', { order_id: order, product_id, budget_category_id, product_name: name, unit, quantity, unit_price_cents: price, total_cents: quantity * price, position })] as const;
  };
  [cement, cementLine] = await line('Cemento', 'bulto', 50, 185_00, 0);
  [, gravelLine] = await line('Grava', 'm³', 5, 450_00, 1);
  await as('manager');
});
afterAll(() => db.$client.end());

async function as(role: Role, projects = [company.project]) {
  const session = await signIn(company, role, projects);
  me = session.userId;
  vi.mocked(currentIdentity).mockResolvedValue(session);
}
const run = async (query: ReturnType<typeof sql>) => (await company.run((tx) => tx.execute(query))).rows;
async function add(table: string, fields: Record<string, unknown>) {
  const id = randomUUID();
  const all = Object.entries({ id, organization_id: company.id, created_by: 'user', ...fields });
  await run(sql`insert into ${sql.identifier(table)} (${sql.join(all.map(([name]) => sql.identifier(name)), sql`, `)}) values (${sql.join(all.map(([, value]) => sql`${value}`), sql`, `)})`);
  return id;
}
async function ask(route: typeof RECEIVE, id: string, body?: object) {
  const answer = await route(new Request('https://app.test/', body && { method: 'POST', body: JSON.stringify(body) }), { params: Promise.resolve({ id }) });
  return { status: answer.status, body: await answer.json() };
}
/** Receives these quantities and answers the lines of that delivery. */
async function receive(cementCount: string, gravelCount = '0', day = '30'): Promise<{ id: string; excess_quantity: string }[]> {
  const items = [{ order_item_id: cementLine, ok_quantity: cementCount }, { order_item_id: gravelLine, ok_quantity: gravelCount }].filter((one) => one.ok_quantity !== '0');
  const { body } = await ask(RECEIVE, order, { id: randomUUID(), received_at: `2026-01-${day}T16:00:00.000Z`, accepts_excess: true, items });
  return body.reception.items;
}
const resolve = (item: { id: string }, answer: string, id: string = randomUUID()) => ask(RESOLVE, order, { id, reception_item_id: item.id, answer });
const stock = async () => (await run(sql`select m.name, trim_scale(s.quantity)::text as quantity from material_stock s join materials m on m.id = s.material_id where location_id = ${site} order by m.name`)).map(({ name, quantity }) => [name, quantity]);
const debts = () => run(sql`select subtotal_cents::int as subtotal, tax_cents::int as tax, (total_cents - paid_cents)::int as pending, status from payables order by created_at, subtotal_cents`);
const costs = async () => (await run(sql`select amount_cents::int as amount from cost_entries where project_id = ${company.project} and budget_category_id is not null and occurred_on = '2026-01-30' order by created_at, amount_cents`)).map(({ amount }) => amount);

test('what really arrived is owed with its VAT and charged to the project at the price of the order', async () => {
  const [item] = await receive('60');
  expect(item).toMatchObject({ excess_quantity: '10', excess_decision: null });
  const { status, body } = await resolve(item!, 'arrived');
  expect(status).toBe(200);
  expect(body).toMatchObject({ status: 'partial', receptions: [{ needs_review: false, items: [{ excess_quantity: '10', excess_decision: 'arrived', excess_decided_by: me }] }] });
  expect(body.receptions[0].items[0].excess_decided_at).toMatch(/^\d{4}-.*Z$/);
  expect(await debts()).toEqual([{ subtotal: 11_100_00, tax: 1_776_00, pending: 12_876_00, status: 'open' }]);
  expect([await costs(), await stock()]).toEqual([[9_250_00, 1_850_00], [['Cemento', '60']]]);
  const [{ part }] = (await run(sql`select budget_category_id as part from purchase_order_items limit 1`)) as [{ part: string }];
  expect((await company.run((tx) => lineCosts(tx, company.project, part))).map(({ description }) => description)).toEqual(['Cemento', 'Cemento']);
  expect(await run(sql`select created_by, project_id, changes->'excess'->>'to' as excess from audit_log where entity_type = 'purchase_order' and action = 'order.approve'`)).toEqual([{ created_by: me, project_id: company.project, excess: 'arrived' }]);
});

test('an order has several excesses, and what arrives after one that is owed is still counted right', async () => {
  const [first] = await receive('60');
  await resolve(first!, 'arrived');
  const [second, gravel] = await receive('5', '6');
  expect(await debts()).toEqual([{ subtotal: 11_100_00, tax: 1_776_00, pending: 12_876_00, status: 'open' }, { subtotal: 2_250_00, tax: 360_00, pending: 2_610_00, status: 'open' }]);
  expect((await resolve(second!, 'returned')).body.receptions.map(({ needs_review }: { needs_review: boolean }) => needs_review).sort()).toEqual([false, true]);
  expect((await resolve(gravel!, 'returned')).body.receptions.map(({ needs_review }: { needs_review: boolean }) => needs_review)).toEqual([false, false]);
  // Nothing of this delivery was owed yet: its account is created.
  const [third] = await receive('5');
  expect(await debts()).toHaveLength(2);
  await resolve(third!, 'arrived');
  expect((await debts())[2]).toEqual({ subtotal: 925_00, tax: 148_00, pending: 1_073_00, status: 'open' });
  expect(await stock()).toEqual([['Cemento', '65'], ['Grava', '5']]);
});

test('what is returned leaves the inventory and is not paid', async () => {
  const [item] = await receive('60');
  const { body } = await resolve(item!, 'returned');
  expect(body.items[0].received_quantity).toBe('50');
  expect(await stock()).toEqual([['Cemento', '50']]);
  expect([await debts(), await costs()]).toEqual([[{ subtotal: 9_250_00, tax: 1_480_00, pending: 10_730_00, status: 'open' }], [9_250_00]]);
  expect(await run(sql`select type, trim_scale(quantity)::text as quantity, reason, created_by from stock_movements where from_location_id = ${site}`)).toEqual([{ type: 'adjustment', quantity: '10', reason: 'Devuelto al proveedor: PED-2026-0001', created_by: me }]);
});

test('only a manager of the project or an Admin decides', async () => {
  const [item] = await receive('60');
  for (const [role, projects, status] of [['resident', undefined, 403], ['accountant', undefined, 403], ['manager', [], 404]] as const) {
    await as(role, projects && [...projects]);
    expect((await resolve(item!, 'returned')).status).toBe(status);
  }
  expect(await stock()).toEqual([['Cemento', '60']]);
  await as('admin', []);
  expect((await resolve(item!, 'returned')).status).toBe(200);
});

test('over the limit of the manager, with what was already added, only an Admin says that it arrived', async () => {
  const [first] = await receive('70');
  expect((await resolve(first!, 'arrived')).status).toBe(200); // $17,632
  const [second] = await receive('12'); // $20,207.20
  const { status, body } = await resolve(second!, 'arrived');
  expect([status, body.error.message]).toEqual([403, 'Con este material el pedido pasa del límite del gerente. Lo decide un Admin.']);
  expect(await debts()).toHaveLength(1);
  await as('admin');
  expect((await resolve(second!, 'arrived')).status).toBe(200);
  const [third] = await receive('1');
  await as('manager');
  expect((await resolve(third!, 'returned')).status).toBe(200);
});

test('a manager does not confirm what arrived over their own order, unless it needs nobody', async () => {
  const [item] = await receive('60');
  await run(sql`update purchase_orders set submitted_by = ${me}`);
  const { status, body } = await resolve(item!, 'arrived');
  expect([status, body.error.message]).toEqual([403, 'No puedes confirmar material de más en un pedido que hiciste. Lo decide un Admin.']);
  expect((await debts())[0]).toMatchObject({ subtotal: 9_250_00 });
  await run(sql`update organizations set auto_approve_limit_cents = 20000_00 where id = ${company.id}`);
  expect((await resolve(item!, 'arrived')).status).toBe(200);
});

test('the same request has no second effect, and two people at the same time leave one answer', async () => {
  const [item, gravel] = await receive('60', '6');
  const id = randomUUID();
  const same = await Promise.all([resolve(item!, 'returned', id), resolve(item!, 'returned', id)]);
  expect(same.map(({ status }) => status)).toEqual([200, 200]);
  expect(same[1].body).toEqual(same[0].body);
  expect((await resolve(item!, 'arrived', id)).body.error.code).toBe('IDEMPOTENCY_CONFLICT');
  expect((await resolve(gravel!, 'arrived', id)).body.error.code).toBe('IDEMPOTENCY_CONFLICT');
  expect((await resolve(gravel!, 'arrived', gravel!.id)).body.error.code).toBe('IDEMPOTENCY_CONFLICT');
  const both = await Promise.all([resolve(gravel!, 'arrived'), resolve(gravel!, 'returned')]);
  expect(both.map(({ status }) => status).sort()).toEqual([200, 409]);
  expect(both.find(({ status }) => status === 409)!.body.error).toMatchObject({ code: 'INVALID_TRANSITION', message: 'Alguien ya decidió qué pasó con este material.' });
  expect((await run(sql`select 1 from audit_log where action = 'order.approve'`))).toHaveLength(2);
  expect((await stock())[0]).toEqual(['Cemento', '50']);
});

test('an account that was paid is owed again only for the excess, and one that was cancelled is not changed', async () => {
  const [item] = await receive('60');
  const [account] = (await run(sql`select id from payables`)) as [{ id: string }];
  await as('admin');
  await ask(PAY, account.id, { id: randomUUID(), amount_cents: 10_730_00, paid_on: '2026-01-31', payment_method: 'transfer' });
  expect((await debts())[0]).toMatchObject({ pending: 0, status: 'paid' });
  await resolve(item!, 'arrived');
  expect(await debts()).toEqual([{ subtotal: 11_100_00, tax: 1_776_00, pending: 2_146_00, status: 'partial' }]);
  expect((await ask(PAY, account.id, { id: randomUUID(), amount_cents: 2_146_00, paid_on: '2026-01-31', payment_method: 'transfer' })).body).toMatchObject({ status: 'paid' });
  expect(await run(sql`select sum(subtotal_cents)::int as subtotal, sum(tax_cents)::int as tax from payable_payments`)).toEqual([{ subtotal: 11_100_00, tax: 1_776_00 }]);

  const [, gravel] = await receive('1', '6');
  await run(sql`update payables set status = 'cancelled' where paid_cents = 0`);
  expect((await resolve(gravel!, 'arrived')).body.error).toMatchObject({ code: 'INVALID_TRANSITION', message: 'La cuenta por pagar de esta entrega se canceló. No se le puede sumar material.' });
  expect(await costs()).toEqual([9_250_00, 1_850_00, 2_250_00]);
  expect((await resolve(gravel!, 'returned')).status).toBe(200);
});

test('what was already used or moved leaves the place below zero, where everybody sees it', async () => {
  const [item] = await receive('60');
  await add('stock_movements', { material_id: cement, type: 'consumption', from_location_id: site, quantity: 55, occurred_on: '2026-01-31' });
  expect((await resolve(item!, 'returned')).status).toBe(200);
  expect(await stock()).toEqual([['Cemento', '-5']]);
});

test('a product of no material has nothing to take out of the inventory', async () => {
  await run(sql`update products set material_id = null`);
  await receive('30');
  const [item] = await receive('30');
  expect((await resolve(item!, 'duplicate')).body.items[0].received_quantity).toBe('30');
  expect(await stock()).toEqual([]);
});

test('for a warehouse it is owed and charged to no project, and over the direct limit an Admin says so', async () => {
  const warehouse = await add('inventory_locations', { name: 'Bodega Norte', kind: 'warehouse' });
  await run(sql`update purchase_order_items set budget_category_id = null`);
  await run(sql`update purchase_orders set project_id = null, location_id = ${warehouse}`);
  const [item, gravel] = await receive('60', '6');
  expect((await resolve(item!, 'arrived')).status).toBe(403);
  expect((await resolve(gravel!, 'returned')).status).toBe(200);
  await as('admin');
  expect((await resolve(item!, 'arrived')).status).toBe(200);
  expect((await debts()).map(({ subtotal }) => subtotal)).toEqual([13_350_00]);
  expect(await run(sql`select 1 from cost_entries`)).toEqual([]);
});

test('a stopped project still pays for what arrived, and a cancelled order does not', async () => {
  const [item, gravel] = await receive('60', '6');
  await run(sql`update projects set status = 'suspended'`);
  expect((await resolve(item!, 'arrived')).status).toBe(200);
  expect((await costs()).at(-1)).toBe(1_850_00);
  await run(sql`update purchase_orders set status = 'cancelled'`);
  expect((await resolve(gravel!, 'arrived')).body.error.message).toBe('Este pedido se canceló. No se le puede sumar material.');
  expect((await resolve(gravel!, 'returned')).status).toBe(200);
});

test('what arrived late without passing the order has no excess to decide', async () => {
  const [first] = await receive('10');
  expect((await resolve(first!, 'returned')).body.error.message).toBe('En este renglón no llegó material de más.');
  await ask(CLOSE, order, { version: (await ask(READ as typeof RECEIVE, order)).body.version });
  const [late] = await receive('10');
  expect((await resolve(late!, 'returned')).body.error.code).toBe('INVALID_TRANSITION');
  expect((await resolve({ id: randomUUID() }, 'returned')).status).toBe(404);
  expect((await resolve(late!, 'lost')).status).toBe(422);
  expect((await ask(READ as typeof RECEIVE, order)).body.receptions.filter(({ needs_review }: { needs_review: boolean }) => needs_review)).toHaveLength(1);
});

const budget = async () => (await company.run((tx) => linesMoney(tx, company.project))).filter(({ id }) => id).map(({ spent_cents, committed_cents }) => [spent_cents, committed_cents])[0];
const received = async () => (await ask(READ as typeof RECEIVE, order)).body.items.map((one: { received_quantity: string }) => one.received_quantity);
const total = (rows: Record<string, unknown>[], name: string) => rows.filter(({ status }) => status !== 'cancelled').reduce((sum, one) => sum + Number(one[name]), 0);

test('a delivery that was registered twice is voided whole: 30 bags stay and 20 are still to come', async () => {
  await receive('30', '2');
  const [item, gravel] = await receive('30', '2');
  expect([item!.excess_quantity, gravel!.excess_quantity]).toEqual(['10', '0']);
  const { status, body } = await resolve(item!, 'duplicate');
  expect([status, body.status, await received()]).toEqual([200, 'partial', ['30', '2']]);
  const voided = body.receptions.find((one: { items: { id: string }[] }) => one.items.some(({ id }) => id === item!.id));
  expect(voided).toMatchObject({ needs_review: false, items: [{ excess_decision: 'duplicate', excess_decided_by: me }, { excess_decision: null }] });
  expect(await stock()).toEqual([['Cemento', '30'], ['Grava', '2']]);
  expect(await run(sql`select type, trim_scale(quantity)::text as quantity, reason, created_by from stock_movements where from_location_id = ${site} order by quantity desc`)).toEqual(['30', '2'].map((quantity) => ({ type: 'adjustment', quantity, reason: 'Entrega registrada dos veces: PED-2026-0001', created_by: me })));
  expect((await debts()).map(({ subtotal, tax, status: now }) => [subtotal, tax, now])).toEqual([[6_450_00, 1_032_00, 'open'], [4_600_00, 736_00, 'cancelled']]);
  expect(await costs()).toEqual([900_00, 5_550_00, 900_00, 3_700_00, -3_700_00, -900_00]);
  expect(await budget()).toEqual([6_450_00, 5_050_00]);
  const [{ part }] = (await run(sql`select budget_category_id as part from purchase_order_items limit 1`)) as [{ part: string }];
  expect((await company.run((tx) => lineCosts(tx, company.project, part))).filter(({ amount_cents }) => amount_cents < 0).map(({ description }) => description).sort()).toEqual(['Cemento', 'Grava']);
  expect(await run(sql`select summary from audit_log where action = 'order.approve'`)).toEqual([{ summary: 'Anuló una entrega registrada dos veces: 30 bultos de Cemento, 2 m³ de Grava. Pedido PED-2026-0001.' }]);
  expect((await resolve(gravel!, 'returned')).status).toBe(409);
});

test('what arrives after voiding adds up to the order, to the cent and with its VAT', async () => {
  await run(sql`update purchase_order_items set quantity = 5, unit_price_cents = 33_35, total_cents = 166_75 where id = ${cementLine}`);
  await receive('3.3');
  const [item] = await receive('3.3');
  await resolve(item!, 'duplicate');
  expect(await budget()).toEqual([110_06, 56_69 + 2_250_00]);
  await receive('0.5');
  await receive('1.2', '5');
  const owed = await debts();
  expect(owed.filter(({ status }) => status !== 'cancelled').map(({ subtotal }) => subtotal).sort()).toEqual([110_06, 16_68, 40_01 + 2_250_00].sort());
  expect([total(owed, 'subtotal'), total(owed, 'tax')]).toEqual([2_416_75, 386_68]);
  expect(await budget()).toEqual([2_416_75, 0]);
});

test('what came over the order and was confirmed before voiding another delivery is owed once', async () => {
  await receive('30');
  const [item] = await receive('30');
  const [late] = await receive('10');
  await resolve(late!, 'arrived');
  expect((await resolve(item!, 'duplicate')).body.status).toBe('partial');
  expect(await budget()).toEqual([7_400_00, 1_850_00 + 2_250_00]);
  await receive('10');
  expect([total(await debts(), 'subtotal'), total(await debts(), 'tax')]).toEqual([9_250_00, 1_480_00]);
  expect([await budget(), await received()]).toEqual([[9_250_00, 2_250_00], ['50', '0']]);
});

test.each([['returned', 'partial', '30', 5_550_00], ['arrived', 'received', '55', 10_175_00]])('what fits only in part waits, and then it can be %s', async (answer, status, count, owed) => {
  // The 20 that fit are of the order: only the other 5 count for the limit.
  await run(sql`update organizations set manager_approve_limit_cents = 14413_00 where id = ${company.id}`);
  await receive('30', '5');
  const [item] = await receive('30');
  const [late] = await receive('25');
  expect((await resolve(item!, 'duplicate')).body).toMatchObject({ status: 'received', receptions: expect.arrayContaining([expect.objectContaining({ needs_review: true })]) });
  expect(total(await debts(), 'subtotal')).toBe(5_550_00 + 2_250_00);
  expect((await resolve(late!, answer)).body).toMatchObject({ status, items: [{ received_quantity: count }, {}] });
  expect(total(await debts(), 'subtotal')).toBe(owed + 2_250_00);
});

const answers = async () => (await run(sql`select trim_scale(i.ok_quantity)::text as quantity, i.excess_decision as answer, r.needs_review from reception_items i join receptions r on r.id = i.reception_id where i.order_item_id = ${cementLine} and i.excess_quantity > 0 order by i.created_at`)).map(({ quantity, answer, needs_review }) => [quantity, answer, needs_review]);

test('what fits again after voiding is owed and charged like the rest of the order, whatever the limit', async () => {
  await run(sql`update organizations set auto_approve_limit_cents = 0, manager_approve_limit_cents = 0 where id = ${company.id}`);
  await receive('30');
  const [item] = await receive('30');
  await receive('20');
  expect((await resolve(item!, 'duplicate')).status).toBe(200);
  expect(await answers()).toEqual([['30', 'duplicate', false], ['20', 'arrived', false]]);
  const owed = await debts();
  expect([owed.filter(({ status }) => status === 'open').map(({ subtotal, tax }) => [subtotal, tax]), await received()]).toEqual([[[5_550_00, 888_00], [3_700_00, 592_00]], ['50', '0']]);
  expect([await budget(), await stock()]).toEqual([[9_250_00, 2_250_00], [['Cemento', '50']]]);
  expect(await run(sql`select summary, project_id, changes->'reason'->>'to' as reason from audit_log where action in ('order.approve', 'payable.cancel') order by action`)).toEqual([
    { summary: 'Anuló una entrega registrada dos veces: 30 bultos de Cemento. Ahora cabe en el pedido y se debe: 20 bultos de Cemento. Pedido PED-2026-0001.', project_id: company.project, reason: null },
    { summary: 'Canceló la cuenta por pagar de PED-2026-0001 de Materiales del Centro.', project_id: company.project, reason: 'Entrega registrada dos veces' }]);
});

test('the oldest fits first, and one whose account was cancelled by hand waits', async () => {
  await receive('30');
  const [item] = await receive('30');
  await receive('15', '0', '31');
  await receive('10', '0', '29');
  await receive('4', '1', '28');
  await receive('5', '0', '31');
  await run(sql`update payables set status = 'cancelled' where subtotal_cents = 450_00`);
  await resolve(item!, 'duplicate');
  expect(await answers()).toEqual([['30', 'duplicate', false], ['15', null, true], ['10', 'arrived', false], ['4', null, true], ['5', 'arrived', false]]);
  // Nothing of the cement is still to come: 19 bags wait for an answer.
  expect(await budget()).toEqual([45 * 185_00 + 450_00, 4 * 450_00]);
});

test('a line that was partly inside the order is charged for the rest', async () => {
  await receive('10', '4');
  const [, gravel] = await receive('20', '4');
  await receive('25');
  await resolve(gravel!, 'duplicate');
  expect((await answers()).at(-1)).toEqual(['25', 'arrived', false]);
  expect(await budget()).toEqual([35 * 185_00 + 4 * 450_00, 15 * 185_00 + 450_00]);
});

test('a delivery registered three times is not taken in part: it waits whole and can be voided too', async () => {
  await run(sql`update purchase_order_items set quantity = 10, total_cents = 1850_00 where id = ${cementLine}`);
  await run(sql`update purchase_order_items set quantity = 40, total_cents = 18000_00 where id = ${gravelLine}`);
  await receive('10', '20');
  const [second] = await receive('10', '20');
  const [third] = await receive('10', '20');
  expect((await resolve(second!, 'duplicate')).status).toBe(200);
  expect((await run(sql`select excess_decision as answer from reception_items where reception_id = (select reception_id from reception_items where id = ${third!.id})`)).map(({ answer }) => answer)).toEqual([null, null]);
  expect((await resolve(third!, 'duplicate')).status).toBe(200);
  expect([total(await debts(), 'subtotal'), await budget(), await received()]).toEqual([1_850_00 + 9_000_00, [10_850_00, 9_000_00], ['10', '20']]);
});

test('for a warehouse what fits again is owed and charged to no project', async () => {
  const warehouse = await add('inventory_locations', { name: 'Bodega Norte', kind: 'warehouse' });
  await run(sql`update purchase_order_items set budget_category_id = null`);
  await run(sql`update purchase_orders set project_id = null, location_id = ${warehouse}`);
  await receive('30');
  const [item] = await receive('30');
  await receive('20');
  expect((await resolve(item!, 'duplicate')).status).toBe(200);
  expect([total(await debts(), 'subtotal'), await run(sql`select 1 from cost_entries`)]).toEqual([9_250_00, []]);
});

test('two people who void different deliveries at once leave the first one', async () => {
  await receive('30');
  const [second] = await receive('30');
  const [third] = await receive('30');
  expect((await Promise.all([resolve(second!, 'duplicate'), resolve(third!, 'duplicate')])).map(({ status }) => status)).toEqual([200, 200]);
  expect([total(await debts(), 'subtotal'), await stock(), (await received())[0]]).toEqual([5_550_00, [['Cemento', '30']], '30']);
});

test('a voided delivery suggests no budget line for its material', async () => {
  await receive('30');
  const [item] = await receive('30', '2');
  const [{ material_id }] = (await run(sql`select material_id from products where name = 'Grava'`)) as [{ material_id: string }];
  const suggested = async () => (await company.run((tx) => readKnownMaterials(tx, [material_id])))[0]!.places.map(({ budget_category_id }) => budget_category_id);
  expect(await suggested()).toEqual([expect.any(String)]);
  await resolve(item!, 'duplicate');
  await add('stock_movements', { material_id, type: 'adjustment', to_location_id: site, quantity: 1, occurred_on: '2026-01-31', reason: 'Conteo' });
  expect(await suggested()).toEqual([null]);
});

test('a delivery that was voided is not the other one of a third', async () => {
  const [first] = await receive('60');
  const [second] = await receive('60');
  expect((await resolve(second!, 'duplicate')).status).toBe(200);
  expect((await resolve(first!, 'duplicate')).body.error).toMatchObject({ code: 'INVALID_TRANSITION', message: 'No hay otra entrega de este material que pueda estar repetida.' });
});

test('a delivery is not voided if it repeats nothing, was partly answered or was paid', async () => {
  const refused = async (item: { id: string }, message: string) => expect((await resolve(item, 'duplicate')).body.error).toMatchObject({ code: 'INVALID_TRANSITION', message });
  const [only, gravel] = await receive('60', '6');
  await refused(only!, 'No hay otra entrega de este material que pueda estar repetida.');
  await resolve(gravel!, 'returned');
  const [second, more] = await receive('60', '6');
  await resolve(more!, 'arrived');
  await refused(second!, 'Ya se decidió sobre otro material de esta entrega. No se puede anular completa.');
  const [account] = (await run(sql`select p.id from payables p join reception_items i on i.reception_id = p.reception_id where i.id = ${only!.id}`)) as [{ id: string }];
  const [third] = await receive('60');
  expect((await resolve(third!, 'duplicate')).status).toBe(200);
  // The one that was voided is no longer another delivery, but the second is.
  await refused(only!, 'Ya se decidió sobre otro material de esta entrega. No se puede anular completa.');
  await run(sql`update reception_items set excess_decision = null, excess_decision_id = null, excess_decided_by = null, excess_decided_at = null where id = ${gravel!.id}`);
  await as('admin');
  const payment = randomUUID();
  await ask(PAY, account.id, { id: payment, amount_cents: 1_00, paid_on: '2026-01-31', payment_method: 'transfer' });
  const before = [await stock(), await costs(), await debts()];
  await refused(only!, 'Esta entrega ya tiene pagos. Cancélalos primero en su cuenta por pagar.');
  expect([await stock(), await costs(), await debts()]).toEqual(before);
  await UNPAY(new Request('https://app.test/', { method: 'POST', body: JSON.stringify({ version: 1, reason: 'No se hizo' }) }), { params: Promise.resolve({ id: account.id, paymentId: payment }) });
  expect((await resolve(only!, 'duplicate')).status).toBe(200);
});

test('voiding also returns the cost of an account that an Admin cancelled, and only that one', async () => {
  await receive('20');
  await run(sql`update payables set status = 'cancelled'`);
  await receive('20');
  const [item] = await receive('20');
  await run(sql`update payables set status = 'cancelled' where subtotal_cents = 1850_00`);
  expect((await resolve(item!, 'duplicate')).status).toBe(200);
  expect(await budget()).toEqual([7_400_00, 1_850_00 + 2_250_00]);
  await receive('10');
  expect((await debts()).at(-1)).toEqual({ subtotal: 1_850_00, tax: 296_00, pending: 2_146_00, status: 'open' });
  expect(await budget()).toEqual([9_250_00, 2_250_00]);
});

test('for a warehouse nothing goes back to a project, and an order that was closed stays so', async () => {
  const warehouse = await add('inventory_locations', { name: 'Bodega Norte', kind: 'warehouse' });
  await run(sql`update purchase_order_items set budget_category_id = null`);
  await run(sql`update purchase_orders set project_id = null, location_id = ${warehouse}`);
  await receive('30');
  await ask(CLOSE, order, { version: (await ask(READ as typeof RECEIVE, order)).body.version, reason: 'Sin existencia' });
  const [item] = await receive('30');
  expect((await resolve(item!, 'duplicate')).body).toMatchObject({ status: 'closed', status_reason: 'Sin existencia', items: [{ received_quantity: '30' }, {}] });
  expect(await run(sql`select trim_scale(quantity)::text as quantity from material_stock where location_id = ${warehouse}`)).toEqual([{ quantity: '30' }]);
  expect([(await debts()).map(({ status }) => status).sort(), await run(sql`select 1 from cost_entries`)]).toEqual([['cancelled', 'open'], []]);
});

test('voiding decides every line at once, one time, whoever asks', async () => {
  await receive('50', '5');
  const [item, gravel] = await receive('50', '5');
  const id = randomUUID();
  const same = await Promise.all([resolve(item!, 'duplicate', id), resolve(item!, 'duplicate', id), resolve(gravel!, 'duplicate')]);
  // Either request may win; the other line is decided with it.
  expect(same.filter(({ status }) => status === 409).length).toBeGreaterThan(0);
  expect((await run(sql`select distinct excess_decision_id from reception_items where excess_decision = 'duplicate'`))).toHaveLength(2);
  expect((await run(sql`select 1 from audit_log where action = 'order.approve'`))).toHaveLength(1);
  expect([await stock(), await received(), (await debts()).map(({ status }) => status)]).toEqual([[['Cemento', '50'], ['Grava', '5']], ['50', '5'], ['open']]);
  const [third] = await receive('50', '5');
  const again = [await resolve(third!, 'duplicate', '11111111-1111-4111-8111-111111111111'), await resolve(third!, 'duplicate', '11111111-1111-4111-8111-111111111111')];
  expect(again.map(({ status }) => status)).toEqual([200, 200]);
  expect(await stock()).toEqual([['Cemento', '50'], ['Grava', '5']]);
});

const setKind = (kind: 'general' | 'exempt') => run(sql`update projects set tax_kind = ${kind}, tax_rate = ${kind === 'exempt' ? 0 : 0.16} where id = ${company.project}`);
const all = async () => (await run(sql`select coalesce(sum(amount_cents), 0)::int as cents from cost_entries`))[0]!.cents;
/** 7 bags at $33.33 and 5 m³ at $33.35, each in its budget line: $400.06 and $64.01 of VAT. */
async function odd() {
  const other = await add('budget_categories', { project_id: company.project, name: 'Muros' });
  await run(sql`update purchase_order_items set quantity = 7, unit_price_cents = 33_33, total_cents = 233_31 where id = ${cementLine}`);
  await run(sql`update purchase_order_items set quantity = 5, unit_price_cents = 33_35, total_cents = 166_75, budget_category_id = ${other} where id = ${gravelLine}`);
  await run(sql`update purchase_orders set subtotal_cents = 400_06, tax_cents = 64_01, total_cents = 464_07`);
}
/** What each budget line spent and has ordered. */
const perLine = async () => (await company.run((tx) => linesMoney(tx, company.project))).filter(({ id }) => id).map(({ spent_cents, committed_cents }) => [spent_cents, committed_cents]);

test('an exempt project is charged to the cent what each delivery owes, and what is committed moves with it', async () => {
  await setKind('exempt');
  await odd();
  expect(await perLine()).toEqual([[0, 270_64], [0, 193_43]]);
  expect(await (await READ(new Request('https://app.test'), { params: Promise.resolve({ id: order }) })).json()).toMatchObject({ subtotal_cents: 400_06, committed_cents: 464_07 });
  let before = 464_07;
  for (const [bags, gravel] of [['1', '0'], ['2', '1'], ['0.5', '1.3'], ['3.5', '2.7']] as const) {
    await receive(bags, gravel);
    const owed = await debts();
    expect(await all()).toBe(total(owed, 'subtotal') + total(owed, 'tax'));
    const lines = await perLine();
    const [spent, ordered] = [0, 1].map((at) => lines.reduce((sum, one) => sum + one[at]!, 0));
    // What is committed is a forecast: at most one cent for each of the two lines.
    expect(Math.abs(spent! + ordered! - before)).toBeLessThanOrEqual(2);
    before = spent! + ordered!;
    const same = { spent_cents: spent, committed_cents: ordered };
    expect(await company.run((tx) => projectMoney(tx, company.project))).toMatchObject(same);
    expect((await company.run((tx) => projectResults(tx, {}))).find(({ id }) => id === company.project)).toMatchObject(same);
  }
  expect((await perLine()).map(([, ordered]) => ordered)).toEqual([0, 0]);
  expect(await all()).toBe(464_07);
});

test('an order that arrives whole costs each budget line of an exempt project what it had committed', async () => {
  await setKind('exempt');
  await odd();
  await receive('7', '5');
  expect(await perLine()).toEqual([[270_64, 0], [193_43, 0]]);
});

test('a project that charges VAT is still charged and committed the subtotal', async () => {
  await odd();
  await receive('7', '1');
  expect(await perLine()).toEqual([[233_31, 0], [33_35, 133_40]]);
});

test('what is accepted over the order costs an exempt project its VAT too, and what is returned costs nothing', async () => {
  await setKind('exempt');
  const [item, gravel] = await receive('60', '6');
  expect(await budget()).toEqual([13_340_00, 0]);
  await resolve(item!, 'arrived');
  await resolve(gravel!, 'returned');
  expect(await budget()).toEqual([13_340_00 + 2_146_00, 0]);
  expect((await debts()).map(({ pending }) => pending)).toEqual([13_340_00 + 2_146_00]);
});

test.each(['exempt', 'general'] as const)('voiding gives back what was charged while the project was %s, and what fits again takes its VAT', async (before) => {
  await setKind(before);
  await receive('30');
  const [item] = await receive('30');
  await setKind('exempt');
  await receive('20');
  const [first, second] = before === 'exempt' ? [6_438_00, 4_292_00] : [5_550_00, 3_700_00];
  expect(await costs()).toEqual([first, second]);
  expect((await resolve(item!, 'duplicate')).status).toBe(200);
  expect((await costs()).slice(2).sort((a, b) => Number(a) - Number(b))).toEqual([-second, 4_292_00]);
  expect(await budget()).toEqual([first + 4_292_00, 2_610_00]);
});

const receptionOf = async (item: { id: string }) => (await run(sql`select reception_id as id from reception_items where id = ${item.id}`))[0]!.id as string;
const wrong = 'Era de otra obra';
async function annul(item: { id: string }, reason = wrong, id = order) {
  const answer = await VOID(new Request('https://app.test/', { method: 'POST', body: JSON.stringify({ reason }) }), { params: Promise.resolve({ id, receptionId: await receptionOf(item) }) });
  return { status: answer.status, body: await answer.json() };
}
const left = async () => (await stock()).filter(([, quantity]) => quantity !== '0');

test('any delivery is voided with a reason: it stays in the history and counts for nothing', async () => {
  const [item] = await receive('30', '2');
  const file_id = await add('files', { storage_key: randomUUID(), original_name: 'remision.jpg', mime_type: 'image/jpeg', size_bytes: 10, status: 'ready' });
  await add('file_links', { file_id, entity_type: 'reception', entity_id: await receptionOf(item!) });
  const { status, body } = await annul(item!);
  expect([status, body.status, await received()]).toEqual([200, 'approved', ['0', '0']]);
  expect(body.receptions).toMatchObject([{ voided_by: me, void_reason: wrong, needs_review: false, files: [{ id: file_id }], items: [{ ok_quantity: '30', excess_decision: null }, { ok_quantity: '2' }] }]);
  expect(body.receptions[0].voided_at).toMatch(/^\d{4}-.*Z$/);
  expect(await left()).toEqual([]);
  expect(await run(sql`select type, trim_scale(quantity)::text as quantity, reason, created_by from stock_movements where from_location_id = ${site} order by quantity desc`)).toEqual(['30', '2'].map((quantity) => ({ type: 'adjustment', quantity, reason: 'Entrega anulada: PED-2026-0001', created_by: me })));
  expect((await debts()).map((one) => one.status)).toEqual(['cancelled']);
  expect([await costs(), await budget()]).toEqual([[900_00, 5_550_00, -5_550_00, -900_00], [0, 11_500_00]]);
  expect(await run(sql`select summary, project_id, changes->'reason'->>'to' as reason from audit_log where action in ('order.approve', 'payable.cancel') order by action`)).toEqual([
    { summary: `Anuló una entrega: 30 bultos de Cemento, 2 m³ de Grava. Pedido PED-2026-0001. Motivo: ${wrong}`, project_id: company.project, reason: wrong },
    { summary: 'Canceló la cuenta por pagar de PED-2026-0001 de Materiales del Centro.', project_id: company.project, reason: `Entrega anulada: ${wrong}` }]);
});

test('a complete order waits for what was voided, and what arrives later adds up to it', async () => {
  await receive('30');
  const [item] = await receive('20', '5');
  expect((await annul(item!)).body.status).toBe('partial');
  expect([await received(), await budget()]).toEqual([['30', '0'], [5_550_00, 5_950_00]]);
  await receive('20', '5');
  expect([total(await debts(), 'subtotal'), total(await debts(), 'tax'), await budget()]).toEqual([11_500_00, 1_840_00, [11_500_00, 0]]);
  expect((await ask(READ as typeof RECEIVE, order)).body.status).toBe('received');
});

test('one that was closed stays closed, also with its project stopped, and what was used leaves the place below zero', async () => {
  const [item] = await receive('30');
  await ask(CLOSE, order, { version: (await ask(READ as typeof RECEIVE, order)).body.version });
  await add('stock_movements', { material_id: cement, type: 'consumption', from_location_id: site, quantity: 25, occurred_on: '2026-01-31' });
  await run(sql`update projects set status = 'suspended'`);
  expect((await annul(item!)).body.status).toBe('closed');
  expect([await stock(), await budget()]).toEqual([[['Cemento', '-25']], [0, 0]]);
});

test('one with payments or with something already decided is not voided, and it says why', async () => {
  const [item] = await receive('30');
  const [account] = (await run(sql`select id from payables`)) as [{ id: string }];
  await as('admin');
  const paid = await ask(PAY, account.id, { id: randomUUID(), amount_cents: 100_00, paid_on: '2026-01-31', payment_method: 'transfer' });
  expect((await annul(item!)).body.error).toMatchObject({ code: 'INVALID_TRANSITION', message: 'Esta entrega ya tiene pagos. Cancélalos primero en su cuenta por pagar.' });
  const [over] = await receive('30');
  await resolve(over!, 'arrived');
  expect((await annul(over!)).body.error).toMatchObject({ code: 'INVALID_TRANSITION', message: 'Ya se decidió qué pasó con el material de más de esta entrega. No se puede anular.' });
  expect(await stock()).toEqual([['Cemento', '60']]);
  const [{ id: paymentId, version }] = paid.body.payments;
  await UNPAY(new Request('https://app.test/', { method: 'POST', body: JSON.stringify({ version, reason: 'No pasó' }) }), { params: Promise.resolve({ id: account.id, paymentId }) });
  expect((await annul(item!)).status).toBe(200);
});

test('repeating it voids it once, and another reason or another person is told that it was already voided', async () => {
  const [item] = await receive('60');
  const same = await Promise.all([annul(item!), annul(item!)]);
  expect(same.map(({ status }) => status)).toEqual([200, 200]);
  expect(same[1].body).toEqual(same[0].body);
  const already = { code: 'INVALID_TRANSITION', message: 'Esta entrega ya está anulada.' };
  expect((await annul(item!, 'Otro motivo')).body.error).toMatchObject(already);
  expect((await resolve(item!, 'arrived')).body.error).toMatchObject(already);
  await as('admin');
  expect((await annul(item!)).body.error).toMatchObject(already);
  expect([await left(), (await debts()).length, await budget()]).toEqual([[], 1, [0, 11_500_00]]);
  expect(await run(sql`select 1 from audit_log where action = 'order.approve'`)).toHaveLength(1);
  // The phone did not know that it had arrived, and sends it again.
  const { id, received_at, ...rest } = same[0].body.receptions[0];
  await run(sql`update receptions set created_by = ${me}, received_by = ${me}`);
  expect((await ask(RECEIVE, order, { id, received_at, notes: rest.notes, accepts_excess: true, items: [{ order_item_id: cementLine, ok_quantity: '60' }] })).status).toBe(200);
  expect(await received()).toEqual(['0', '0']);
  // One that was registered twice was already voided too.
  await receive('30');
  const [twice] = await receive('30');
  await resolve(twice!, 'duplicate');
  expect((await annul(twice!)).body.error).toMatchObject(already);
});

test('only a manager of the project or an Admin voids, with a reason and a delivery of that order', async () => {
  const [item] = await receive('30');
  expect((await annul(item!, 'no')).body.error.fields).toEqual({ reason: 'Escribe el motivo, de al menos 3 letras.' });
  const other = await add('purchase_orders', { supplier_id: (await run(sql`select id from suppliers`))[0]!.id, project_id: company.project, location_id: site, status: 'partial' });
  expect((await annul(item!, wrong, other)).status).toBe(404);
  for (const [role, projects, status] of [['resident', undefined, 403], ['accountant', undefined, 403], ['manager', [], 404]] as const) {
    await as(role, projects && [...projects]);
    expect((await annul(item!)).status).toBe(status);
  }
  expect(await stock()).toEqual([['Cemento', '30']]);
  // The order of a warehouse is of every manager.
  await run(sql`update purchase_orders set project_id = null where id = ${order}`);
  expect((await annul(item!)).status).toBe(200);
});

test('what fits again is owed, and another delivery at the same time is kept', async () => {
  const [item] = await receive('30');
  await receive('30');
  const [{ status, body }] = await Promise.all([annul(item!), receive('0', '5')]);
  expect(status).toBe(200);
  expect(body.receptions.flatMap(({ items }: { items: { excess_decision: string }[] }) => items.map((one) => one.excess_decision))).toContain('arrived');
  expect([await received(), await budget()]).toEqual([['30', '5'], [7_800_00, 3_700_00]]);
});

test('an order whose deliveries were all voided is cancelled, but not edited: its history needs its lines', async () => {
  const [item] = await receive('30');
  const { version } = (await annul(item!)).body;
  expect((await ask(REOPEN, order, { version })).body.error.code).toBe('INVALID_TRANSITION');
  expect((await ask(CANCEL, order, { version, reason: 'Ya no hace falta' })).body.status).toBe('cancelled');
  expect(await budget()).toEqual([0, 0]);
});

test('one that only brought damaged material is voided too, and a delivery that does not exist is not found', async () => {
  const { body } = await ask(RECEIVE, order, { id: randomUUID(), received_at: '2026-01-30T16:00:00.000Z', items: [{ order_item_id: cementLine, damaged_quantity: '3' }] });
  expect((await annul(body.reception.items[0])).body).toMatchObject({ status: 'approved', receptions: [{ void_reason: wrong }] });
  expect(await run(sql`select summary from audit_log where action = 'order.approve'`)).toEqual([{ summary: `Anuló una entrega que llegó dañada. Pedido PED-2026-0001. Motivo: ${wrong}` }]);
  expect([await stock(), await debts()]).toEqual([[], []]);
  for (const receptionId of [randomUUID(), 'x']) {
    const answer = await VOID(new Request('https://app.test/', { method: 'POST', body: JSON.stringify({ reason: wrong }) }), { params: Promise.resolve({ id: order, receptionId }) });
    expect(answer.status).toBe(404);
  }
});

test.each([[0, 1], [1, 0]])('what the app accepted by itself does not keep a delivery from being voided: %i before %i', async (...turns) => {
  const both = [(await receive('30'))[0]!, (await receive('30'))[0]!];
  for (const turn of turns) expect((await annul(both[turn]!)).status).toBe(200);
  expect([(await ask(READ as typeof RECEIVE, order)).body.status, await received(), await left(), await budget()]).toEqual(['approved', ['0', '0'], [], [0, 11_500_00]]);
  expect((await debts()).map((one) => one.status)).toEqual(['cancelled', 'cancelled']);
});

test('also what was accepted when a repeated delivery was voided', async () => {
  const [good] = await receive('30');
  const [twice] = await receive('30');
  const [late] = await receive('20');
  await resolve(twice!, 'duplicate');
  expect((await answers()).at(-1)).toEqual(['20', 'arrived', false]);
  expect((await annul(late!)).status).toBe(200);
  expect((await annul(good!)).body.status).toBe('approved');
  expect([await left(), await budget()]).toEqual([[], [0, 11_500_00]]);
});
