import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { POST as CANCEL } from '@/app/api/receivables/[id]/cancel/route';
import { POST as CANCEL_PAYMENT } from '@/app/api/receivables/[id]/payments/[paymentId]/cancel/route';
import { POST as PAY } from '@/app/api/receivables/[id]/payments/route';
import { POST } from '@/app/api/receivables/route';
import type { Role } from '@/core/shared/permissions';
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
beforeEach(async () => { company = await createCompany(db); await as('accountant'); });
afterAll(() => db.$client.end());

const as = async (role: Role, projects = [company.project]) => vi.mocked(currentIdentity).mockResolvedValue(await signIn(company, role, projects));
const run = async (query: ReturnType<typeof sql>) => (await company.run((tx) => tx.execute(query))).rows;
const answerOf = async (response: Promise<Response>) => { const answer = await response; return { status: answer.status, body: await answer.json() }; };
const send = (body: unknown) => new Request('https://app.test/', { method: 'POST', body: JSON.stringify(body) });
const at = (id: string) => ({ params: Promise.resolve({ id }) });
const create = async (more = {}) => (await answerOf(POST(send({ id: randomUUID(), source_type: 'other', description: 'Renta de andamios', debtor_name: 'Constructora Norte', project_id: company.project, due_date: '2026-01-20', total_cents: 100_00, has_invoice: true, ...more })))).body as { id: string; version: number };
const pay = (id: string, amount_cents: number, more = {}) => answerOf(PAY(send({ id: randomUUID(), amount_cents, paid_on: '2026-01-10', payment_method: 'transfer', ...more }), at(id)));
const cancel = (id: string, body: object) => answerOf(CANCEL(send(body), at(id)));
const cancelPayment = (id: string, paymentId: string, body: object) => answerOf(CANCEL_PAYMENT(send(body), { params: Promise.resolve({ id, paymentId }) }));
const reason = 'El cheque rebotó';

test('three partial payments add up to the exact subtotal and VAT', async () => {
  const { id } = await create();
  for (const cents of [33_33, 33_33, 33_34]) expect((await pay(id, cents)).status).toBe(201);
  expect(await run(sql`select sum(subtotal_cents)::int as subtotal, sum(tax_cents)::int as tax, count(*)::int as count from transactions where source_type = 'receivable_payment'`)).toEqual([{ subtotal: 86_21, tax: 13_79, count: 3 }]);
  expect(await run(sql`select status from receivables`)).toEqual([{ status: 'paid' }]);
});

test('cancelling a payment cancels its income and gives the balance back, once', async () => {
  const { id } = await create();
  await pay(id, 60_00);
  const { body: { payment } } = await pay(id, 40_00);
  expect((await cancelPayment(id, payment.id, { version: 1, reason: 'x' })).body.error.fields).toHaveProperty('reason');
  expect((await cancelPayment(id, payment.id, { version: 2, reason })).body.error.code).toBe('VERSION_CONFLICT');
  const both = await Promise.all([1, 2].map(() => cancelPayment(id, payment.id, { version: 1, reason })));
  for (const { status, body } of both) expect([status, body.status, body.paid_cents, body.pending_cents]).toEqual([200, 'partial', 60_00, 40_00]);
  const cancelled = both[0]!.body.payments.find((one: { id: string }) => one.id === payment.id);
  expect(cancelled).toMatchObject({ cancel_reason: reason, cancelled_at: expect.any(String) });
  expect(await run(sql`select status, decision_reason from transactions where id = ${cancelled.transaction_id}`)).toEqual([{ status: 'cancelled', decision_reason: reason }]);
  expect(await run(sql`select count(*)::int as count from audit_log where summary like 'Canceló un cobro%'`)).toEqual([{ count: 1 }]);
  expect((await cancelPayment(id, payment.id, { version: 1, reason: 'Otro motivo' })).body.error.code).toBe('INVALID_TRANSITION');
  expect((await pay(id, 40_00)).body.receivable.status).toBe('paid');
});

/** Its account is the one of an approved estimate. */
async function estimateOf(id: string) {
  const estimate = randomUUID();
  await run(sql`insert into estimates (id, organization_id, created_by, project_id, issue_date, due_date, subtotal_cents, tax_cents, total_cents, amortization_cents, amortization_rate, tax_rate) values (${estimate}, ${company.id}, 'user', ${company.project}, '2026-01-10', '2026-01-20', 8621, 1379, 10000, 0, 0, 0.16)`);
  await run(sql`update estimates set status = 'approved' where id = ${estimate}`);
  await run(sql`update receivables set source_type = 'estimate', source_id = ${estimate} where id = ${id}`);
  return async () => (await run(sql`select status from estimates where id = ${estimate}`))[0]!.status;
}

test('the tax that the client withheld settles the account without being money, and is cancelled with its payment', async () => {
  const { id } = await create({ total_cents: 11_600_00 });
  const status = await estimateOf(id);
  const { body: { payment, receivable } } = await pay(id, 11_475_00, { withheld_cents: 125_00 });
  expect(payment).toMatchObject({ amount_cents: 11_475_00, withheld_cents: 125_00, subtotal_cents: 9_875_00, tax_cents: 1_600_00 });
  expect(receivable).toMatchObject({ status: 'paid', paid_cents: 11_600_00, withheld_cents: 125_00, pending_cents: 0 });
  expect(await status()).toBe('paid');
  const income = () => run(sql`select status, subtotal_cents::int as subtotal, tax_cents::int as tax, total_cents::int as total from transactions`);
  expect(await income()).toEqual([{ status: 'approved', subtotal: 9_875_00, tax: 1_600_00, total: 11_475_00 }]);
  const { body } = await cancelPayment(id, payment.id, { version: 1, reason });
  expect(body).toMatchObject({ status: 'open', paid_cents: 0, withheld_cents: 0, pending_cents: 11_600_00, payments: [{ withheld_cents: 125_00, cancel_reason: reason }] });
  expect([await status(), (await income())[0]!.status]).toEqual(['approved', 'cancelled']);
  expect(await run(sql`select changes -> 'paid_cents' as paid, changes -> 'withheld_cents' as withheld from audit_log where summary like 'Canceló un cobro%'`)).toEqual([{ paid: { from: 11_600_00, to: 0 }, withheld: { from: 125_00, to: 0 } }]);
});

test('the estimate of a cancelled payment goes back to approved', async () => {
  const { id } = await create();
  const status = await estimateOf(id);
  const { body: { payment } } = await pay(id, 100_00);
  expect(await status()).toBe('paid');
  await cancelPayment(id, payment.id, { version: 1, reason });
  expect(await status()).toBe('approved');
  expect((await cancel(id, { version: 9, reason })).body.error.message).toContain('otro documento');
});

test('an account is cancelled only without payments, and then it takes none', async () => {
  const { id } = await create();
  const { body: { payment, receivable } } = await pay(id, 60_00);
  expect((await cancel(id, { version: receivable.version, reason })).body.error.message).toContain('Cancélalos primero');
  const { body } = await cancelPayment(id, payment.id, { version: 1, reason });
  expect((await cancel(id, { version: 1, reason })).body.error.code).toBe('VERSION_CONFLICT');
  expect((await cancel(id, { version: body.version, reason })).body).toMatchObject({ status: 'cancelled', pending_cents: 0 });
  expect((await cancel(id, { version: body.version, reason })).status).toBe(200);
  expect((await cancel(id, { version: body.version, reason: 'Otro motivo' })).body.error.code).toBe('INVALID_TRANSITION'); // Somebody else, at the same time.
  expect((await cancel(id, { version: body.version + 1, reason: 'Otro motivo' })).body.error.code).toBe('INVALID_TRANSITION');
  expect(await run(sql`select changes -> 'reason' ->> 'to' as reason from audit_log where summary = 'Canceló la cuenta por cobrar: Renta de andamios.'`)).toEqual([{ reason }]);
  expect((await pay(id, 1_00)).status).toBe(409);
});

test('paying and cancelling the account at the same time never leaves a payment in a cancelled one', async () => {
  const { id, version } = await create();
  const [paid, cancelled] = await Promise.all([pay(id, 10_00), cancel(id, { version, reason })]);
  expect([[201, 409], [409, 200]]).toContainEqual([paid.status, cancelled.status]);
});

test('only who corrects the books cancels, and never the payment of another account', async () => {
  const [{ id, version }, another] = [await create(), await create()];
  const { body: { payment } } = await pay(id, 10_00);
  expect((await cancelPayment(another.id, payment.id, { version: 1, reason })).status).toBe(404);
  for (const role of ['manager', 'resident'] as const) {
    await as(role);
    expect([(await cancel(id, { version, reason })).status, (await cancelPayment(id, payment.id, { version: 1, reason })).status]).toEqual([403, 403]);
  }
});
