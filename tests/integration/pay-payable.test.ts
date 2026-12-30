import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { POST as CANCEL_ACCOUNT } from '@/app/api/payables/[id]/cancel/route';
import { POST as CANCEL } from '@/app/api/payables/[id]/payments/[paymentId]/cancel/route';
import { POST as PAY } from '@/app/api/payables/[id]/payments/route';
import { POST as RECEIVE } from '@/app/api/purchase-orders/[id]/receptions/route';
import { POST as CANCEL_MOVEMENT } from '@/app/api/transactions/[id]/cancel/route';
import type { Role } from '@/core/shared/permissions';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { currentIdentity } from '@/lib/server/session';
import { createCompany, signIn } from './fixtures';

vi.mock('@/lib/server/session', () => ({ currentIdentity: vi.fn(async () => null) }));

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
let [company, account] = [] as unknown as [Awaited<ReturnType<typeof createCompany>>, string];
beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  vi.stubEnv('DATABASE_URL', url);
});
/** An order of 100.00 plus VAT that arrived complete. */
beforeEach(async () => {
  company = await createCompany(db);
  const supplier = await add('suppliers', { name: 'Concretos Hidalgo' });
  const part = await add('budget_categories', { project_id: company.project, name: 'Cimentación' });
  const [site] = await run(sql`select id from inventory_locations where project_id = ${company.project}`);
  const order = await add('purchase_orders', { supplier_id: supplier, project_id: company.project, location_id: site!.id, tax_rate: 0.16, status: 'approved', folio: 'PED-2026-0043', subtotal_cents: 100_00, tax_cents: 16_00, total_cents: 116_00 });
  const product = await add('products', { supplier_id: supplier, name: 'Concreto', unit: 'm³', current_price_cents: 100_00 });
  const line = await add('purchase_order_items', { order_id: order, product_id: product, budget_category_id: part, product_name: 'Concreto', unit: 'm³', quantity: 1, unit_price_cents: 100_00, total_cents: 100_00 });
  await as('admin');
  expect((await ask(RECEIVE, { id: order }, { id: randomUUID(), received_at: '2026-01-10T16:00:00Z', items: [{ order_item_id: line, ok_quantity: '1' }] })).status).toBe(201);
  account = (await run(sql`select id from payables`))[0]!.id as string;
  await as('accountant');
});
afterAll(() => db.$client.end());

const as = async (role: Role, where = company) => vi.mocked(currentIdentity).mockResolvedValue(await signIn(where, role, [where.project]));
const run = async (query: ReturnType<typeof sql>) => (await company.run((tx) => tx.execute(query))).rows;
async function add(table: string, fields: Record<string, unknown>): Promise<string> {
  const id = randomUUID();
  const all = { id, organization_id: company.id, created_by: 'user', ...fields };
  await run(sql`insert into ${sql.identifier(table)} (${sql.join(Object.keys(all).map((name) => sql.identifier(name)), sql`, `)}) values (${sql.join(Object.values(all).map((value) => sql`${value}`), sql`, `)})`);
  return id;
}
async function ask<P>(route: (request: Request, context: { params: Promise<P> }) => Promise<Response>, params: P, body: unknown) {
  const answer = await route(new Request('https://app.test/', { method: 'POST', body: JSON.stringify(body) }), { params: Promise.resolve(params) });
  return { status: answer.status, body: await answer.json() };
}
const payment = (amount_cents: number, more = {}) => ({ id: randomUUID(), amount_cents, paid_on: '2026-01-20', payment_method: 'transfer', ...more });
const pay = (body: object, id = account) => ask(PAY, { id }, body);
const cancel = (paymentId: string, body: object) => ask(CANCEL, { id: account, paymentId }, body);
const costs = async () => (await run(sql`select sum(amount_cents)::int as cost from cost_entries`))[0]!.cost;
const spent = () => run(sql`select total_cents::int as total, status, category, source_type from transactions order by created_at`);

test('an order is paid in parts: the money goes out each time, and the project is charged only once', async () => {
  expect(await costs()).toBe(100_00);
  const first = await pay(payment(50_01));
  expect(first).toMatchObject({ status: 201, body: { status: 'partial', paid_cents: 50_01, pending_cents: 65_99, payments: [{ amount_cents: 50_01, transaction_id: expect.any(String) }] } });
  expect((await pay(payment(65_99))).body).toMatchObject({ status: 'paid', pending_cents: 0 });
  expect(await run(sql`select sum(subtotal_cents)::int as subtotal, sum(tax_cents)::int as tax from payable_payments`)).toEqual([{ subtotal: 100_00, tax: 16_00 }]);
  expect(await spent()).toEqual([50_01, 65_99].map((total) => ({ total, status: 'approved', category: 'materials', source_type: 'payable_payment' })));
  expect(await costs()).toBe(100_00);
  expect((await pay(payment(1))).body.error).toMatchObject({ code: 'INVALID_TRANSITION', message: 'Esta cuenta ya está pagada.' });
});

test('the same payment sent again is saved once, and two at the same time never go over the balance', async () => {
  const body = payment(16_00);
  expect((await Promise.all([pay(body), pay(body)])).map(({ status }) => status).sort()).toEqual([200, 201]);
  expect((await pay({ ...body, amount_cents: 15_00 })).body.error.code).toBe('IDEMPOTENCY_CONFLICT');
  const answers = await Promise.all([pay(payment(60_00)), pay(payment(60_00))]);
  expect(answers.map(({ status }) => status).sort()).toEqual([201, 422]);
  expect(answers.find(({ status }) => status === 422)!.body.error.fields).toEqual({ amount_cents: 'El monto es mayor a lo que falta por pagar.' });
  expect(await spent()).toHaveLength(2);
});

test('a cancelled payment keeps its reason, and the company owes it again', async () => {
  const { id } = (await pay(payment(116_00))).body.payments[0];
  expect((await cancel(id, { version: 1, reason: '' })).body.error.fields).toHaveProperty('reason');
  expect((await cancel(id, { version: 2, reason: 'Rebotó' })).body.error.code).toBe('VERSION_CONFLICT');
  const answer = await cancel(id, { version: 1, reason: 'Rebotó' });
  expect(answer).toMatchObject({ status: 200, body: { status: 'open', paid_cents: 0, pending_cents: 116_00, payments: [{ cancel_reason: 'Rebotó' }] } });
  expect(await cancel(id, { version: 1, reason: 'Rebotó' })).toEqual(answer);
  expect((await cancel(id, { version: 1, reason: 'Otro motivo' })).body.error.code).toBe('INVALID_TRANSITION');
  expect(await spent()).toMatchObject([{ status: 'cancelled' }]);
  expect(await costs()).toBe(100_00);
  expect((await pay(payment(116_00))).body).toMatchObject({ status: 'paid', payments: [{ cancelled_at: null }, { cancel_reason: 'Rebotó' }] });
  expect((await cancel(randomUUID(), { version: 1, reason: 'Rebotó' })).status).toBe(404);
  expect((await run(sql`select summary from audit_log where entity_type = 'payable' order by created_at, summary`)).map(({ summary }) => summary)).toEqual(['Registró un pago de PED-2026-0043 de Concretos Hidalgo.', 'Canceló un pago de PED-2026-0043 de Concretos Hidalgo.', 'Registró un pago de PED-2026-0043 de Concretos Hidalgo.']);
});

test('one of several payments is cancelled alone, and what is missing still adds up', async () => {
  const { id } = (await pay(payment(33_33))).body.payments[0];
  await pay(payment(50_00));
  expect((await cancel(id, { version: 1, reason: 'Rebotó' })).body).toMatchObject({ status: 'partial', paid_cents: 50_00, pending_cents: 66_00 });
  expect((await spent()).map(({ status }) => status)).toEqual(['cancelled', 'approved']);
  expect((await pay(payment(66_00))).body.status).toBe('paid');
  expect(await run(sql`select sum(subtotal_cents)::int as subtotal, sum(tax_cents)::int as tax from payable_payments where cancelled_at is null`)).toEqual([{ subtotal: 100_00, tax: 16_00 }]);
});

test('the money that went out is only cancelled from its account', async () => {
  const { transaction_id } = (await pay(payment(10_00))).body.payments[0];
  expect((await ask(CANCEL_MOVEMENT, { id: transaction_id }, { version: 1, reason: 'Me equivoqué' })).body.error.message).toBe('Este movimiento viene de un cobro o un pago. Cancélalo desde ahí.');
});

test('a payment needs its data, a day that already came and an account that is owed', async () => {
  expect((await pay({ id: randomUUID() })).body.error.fields).toMatchObject({ amount_cents: 'Escribe cuánto pagaste.', paid_on: 'Elige la fecha del pago.', payment_method: 'Elige la forma de pago.' });
  expect((await pay(payment(1, { paid_on: '2999-01-01' }))).body.error.fields).toEqual({ paid_on: 'La fecha no puede ser futura.' });
  await run(sql`update projects set status = 'cancelled' where id = ${company.project}`);
  expect((await pay(payment(1_00))).status).toBe(201);
  await run(sql`update payables set status = 'cancelled'`);
  expect((await pay(payment(1_00))).body.error.message).toBe('Esta cuenta está cancelada.');
  const [{ id }] = (await run(sql`select id from payable_payments`)) as [{ id: string }];
  expect((await cancel(id, { version: 1, reason: 'Rebotó' })).body).toMatchObject({ status: 'cancelled', paid_cents: 0, pending_cents: 0 });
});

test('only who pays can do it, and never for another company', async () => {
  const { id } = (await pay(payment(1_00))).body.payments[0];
  const both = async () => [(await pay(payment(1_00))).status, (await cancel(id, { version: 1, reason: 'Rebotó' })).status];
  for (const role of ['manager', 'resident'] as const) { await as(role); expect(await both()).toEqual([403, 403]); }
  company = await createCompany(db);
  await as('admin');
  expect(await both()).toEqual([404, 404]);
});

test('only an Admin cancels an account without payments: nothing is owed, and the cost stays in the project', async () => {
  const drop = (body: object, id = account) => ask(CANCEL_ACCOUNT, { id }, body);
  const [{ version }] = await run(sql`select version from payables`) as [{ version: number }];
  const asked = { version, reason: 'El proveedor perdonó la deuda' };
  for (const role of ['accountant', 'manager', 'resident'] as const) {
    await as(role);
    expect([role, (await drop(asked)).status]).toEqual([role, 403]);
  }
  await as('admin');
  expect((await drop({ version, reason: 'no' })).body.error.fields).toEqual({ reason: 'Escribe el motivo, de al menos 3 letras.' });
  expect((await drop({ ...asked, version: version + 5 })).body.error.code).toBe('VERSION_CONFLICT');
  const paid = (await pay(payment(16_00))).body;
  expect((await drop({ ...asked, version: paid.version })).body.error).toMatchObject({ code: 'INVALID_TRANSITION', message: 'Esta cuenta tiene pagos. Cancélalos primero.' });
  await cancel(paid.payments[0].id, { version: 1, reason: 'Se rechazó' });
  const [now] = await run(sql`select version from payables`) as [{ version: number }];
  const answers = [await drop({ ...asked, version: now.version }), await drop({ ...asked, version: now.version })]; // the second one lost its answer
  expect(answers.map(({ status, body }) => [status, body.status, body.pending_cents])).toEqual([[200, 'cancelled', 0], [200, 'cancelled', 0]]);
  expect((await drop({ version: now.version, reason: 'Otro motivo' })).body.error).toMatchObject({ code: 'INVALID_TRANSITION', message: 'Esta cuenta ya está cancelada.' });
  expect((await pay(payment(1_00))).body.error.message).toBe('Esta cuenta está cancelada.');
  expect(await costs()).toBe(100_00);
  expect(await run(sql`select changes->'reason'->>'to' as reason, entity_type from audit_log where action = 'payable.cancel'`)).toEqual([{ reason: 'El proveedor perdonó la deuda', entity_type: 'payable' }]);
  await as('admin', await createCompany(db));
  expect((await drop(asked)).status).toBe(404);
});
