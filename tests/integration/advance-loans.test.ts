import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { GET as READ_RECEIPT } from '@/app/api/payroll-items/[id]/route';
import { POST as CANCEL } from '@/app/api/payroll-periods/[id]/cancel/route';
import { POST as CLOSE } from '@/app/api/payroll-periods/[id]/close/route';
import { POST } from '@/app/api/payroll-periods/route';
import { GET as ADVANCES, POST as GIVE } from '@/app/api/salary-advances/route';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { currentIdentity } from '@/lib/server/session';
import { createCompany, signIn } from './fixtures';

vi.mock('@/lib/server/session', () => ({ currentIdentity: vi.fn(async () => null) }));
// The first law is of 2027, and only a period that already ended is closed.
vi.mock('@/db/transactions', async (original) => ({ ...(await original<typeof import('@/db/transactions')>()), companyDays: async () => ({ today: '2027-12-31', stopped: null }) }));

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
let company: Awaited<ReturnType<typeof createCompany>>;
let mason = '';
beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  vi.stubEnv('DATABASE_URL', url);
});
beforeEach(async () => {
  company = await createCompany(db);
  mason = randomUUID();
  await run(sql`update organizations set wage_includes_rest = false where id = ${company.id}`);
  await run(sql`insert into employees (id, organization_id, created_by, name, category, daily_wage_cents, trade) values (${mason}, ${company.id}, 'user', 'José', 'Albañil', 48000, 'mason')`);
  vi.mocked(currentIdentity).mockResolvedValue(await signIn(company, 'accountant'));
});
afterAll(() => db.$client.end());

const run = async (query: ReturnType<typeof sql>) => (await company.run((tx) => tx.execute(query))).rows;
const answerOf = async (response: Promise<Response>) => { const answer = await response; return { status: answer.status, body: await answer.json() }; };
const send = (body: unknown) => new Request('https://app.test/', { method: 'POST', body: JSON.stringify(body) });
const at = (id: string) => ({ params: Promise.resolve({ id }) });
const work = async (...days: string[]) => { for (const day of days) await run(sql`insert into attendance (id, organization_id, created_by, employee_id, project_id, work_date, day_fraction, daily_wage_cents) values (${randomUUID()}, ${company.id}, 'user', ${mason}, ${company.project}, ${day}, 1, 48000)`); };
/** January 4, 2027 is a Monday. Six days are $2,880, and $3,360 with the rest. */
const firstWeek = ['04', '05', '06', '07', '08', '09'].map((day) => `2027-01-${day}`);
const asked = (amount_cents: number, given_on: string) => ({ id: randomUUID(), employee_id: mason, amount_cents, given_on, payment_method: 'cash' });
const give = (amount: number, day: string) => answerOf(GIVE(send(asked(amount, day))));
const open = async (starts_on: string, ends_on: string) => (await answerOf(POST(send({ id: randomUUID(), project_id: null, starts_on, ends_on })))).body;
const close = ({ id, net_cents, seen }: { id: string; net_cents: number; seen: string }, deductions: number[] = []) => answerOf(CLOSE(send({ version: 1, net_cents, seen, deductions: deductions.map((amount_cents) => ({ employee_id: mason, amount_cents })) }), at(id)));
const payOf = (period: { employees: { pay: object }[] }) => period.employees[0]!.pay;
const receipt = async (period: { employees: { id: string }[] }) => (await answerOf(READ_RECEIPT(new Request('https://app.test/'), at(period.employees[0]!.id)))).body;
const balance = async (more = '') => (await answerOf(ADVANCES(new Request(`https://app.test/?employee_id=${mason}${more}`)))).body;
const refusal = ({ status, body }: Awaited<ReturnType<typeof give>>) => [status, body.error?.fields?.amount_cents];

test('an advance given after the period waits for the next one, and the draft, the balance and the receipt say it is owed', async () => {
  await work('2027-01-04', '2027-01-05', '2027-01-06');
  expect((await give(300_00, '2027-01-05')).status).toBe(201);
  expect((await give(200_00, '2027-01-06')).status).toBe(201);
  const draft = await open('2027-01-04', '2027-01-05');
  expect(payOf(draft)).toMatchObject({ gross_cents: 1_120_00, deductions_cents: 300_00, net_cents: 820_00, pending_advances_cents: 200_00 });
  expect((await balance()).pending_cents).toBe(500_00);
  const closed = await close(draft);
  expect([closed.status, payOf(closed.body)]).toEqual([200, expect.objectContaining({ deductions_cents: 300_00, net_cents: 820_00 })]);
  expect([(await receipt(closed.body)).pending_advances_cents, (await balance()).pending_cents]).toEqual([200_00, 200_00]);
  expect(payOf(await open('2027-01-04', '2027-01-06'))).toMatchObject({ deductions_cents: 200_00, pending_advances_cents: 0 });
});

test('an advance from before 2027 is still taken whole, also from a period that ended before', async () => {
  await work('2026-12-21', ...firstWeek);
  const { body } = await give(20_000_00, '2026-12-30');
  expect([body.loan_cents, await balance('&given_on=2026-12-30')]).toEqual([null, expect.not.objectContaining({ loan_room_cents: expect.anything() })]);
  expect(payOf(await open('2026-12-21', '2026-12-26'))).toMatchObject({ gross_cents: 480_00, net_cents: 0 });
  expect(payOf(await open('2027-01-04', '2027-01-09'))).toMatchObject({ gross_cents: 3_360_00, net_cents: 0, pending_advances_cents: 20_000_00 - 3_360_00 });
});

test('of a loan of $1,000 a mason returns $164.64 each week, and $835.36 stay', async () => {
  expect((await give(1_000_00, '2027-01-03')).body).toMatchObject({ amount_cents: 1_000_00, loan_cents: 1_000_00, pending_cents: 1_000_00 });
  await work(...firstWeek);
  expect(await balance()).toMatchObject({ earned_cents: 3_360_00, pending_cents: 1_000_00, loan_cents: 1_000_00, deduct_cents: 164_64 });
  const draft = await open('2027-01-04', '2027-01-09');
  expect(payOf(draft)).toMatchObject({ gross_cents: 3_360_00, deductions_cents: 164_64, net_cents: 3_195_36, pending_advances_cents: 835_36 });
  // Agreeing to more does not go over the limit.
  const { status, body } = await close(draft, [900_00]);
  expect([status, payOf(body)]).toEqual([200, expect.objectContaining({ deductions_cents: 164_64 })]);
  expect(await receipt(body)).toMatchObject({ deductions_cents: 164_64, net_cents: 3_195_36, pending_advances_cents: 835_36 });
  expect(await balance()).toMatchObject({ earned_cents: 0, pending_cents: 835_36, loan_cents: 835_36, deduct_cents: 0 });
  await answerOf(CANCEL(send({ version: 2 }), at(draft.id)));
  expect(await balance()).toMatchObject({ pending_cents: 1_000_00, loan_cents: 1_000_00, deduct_cents: 164_64 });
  // Who earns the minimum has nothing taken.
  await run(sql`update attendance set daily_wage_cents = 40160`);
  expect(payOf(await open('2027-01-04', '2027-01-09'))).toMatchObject({ deductions_cents: 0, pending_advances_cents: 1_000_00 });
});

test('what was already earned that day is on account, and the split does not move when the lists do', async () => {
  // Three days are $1,680 with the rest. What is worked later was not earned yet.
  await work(...firstWeek);
  expect(await balance('&given_on=2027-01-06')).toMatchObject({ on_account_room_cents: 1_680_00, loan_room_cents: 14_400_00 });
  expect((await give(1_000_00, '2027-01-06')).body.loan_cents).toBe(0);
  const again = asked(1_000_00, '2027-01-06');
  const { body } = await answerOf(GIVE(send(again)));
  expect(body.loan_cents).toBe(320_00);
  expect(await balance('&given_on=2027-01-06')).toMatchObject({ on_account_room_cents: 0, loan_room_cents: 14_080_00 });
  await run(sql`delete from attendance where work_date = '2027-01-04'`);
  // Its answer was lost: the same one comes back.
  expect(await answerOf(GIVE(send(again)))).toEqual({ status: 200, body });
  // Five days, $2,800: all that is on account and 30 % of what goes over the minimum.
  const draft = await open('2027-01-04', '2027-01-09');
  expect(payOf(draft)).toMatchObject({ gross_cents: 2_800_00, deductions_cents: 1_680_00 + 137_19, pending_advances_cents: 182_81 });
  // They agreed to less: what is on account goes first.
  const closed = await close({ ...draft, net_cents: 2_800_00 - 1_700_00 }, [1_700_00]);
  expect([closed.status, payOf(closed.body)]).toEqual([200, expect.objectContaining({ deductions_cents: 1_700_00 })]);
  expect(await balance()).toMatchObject({ pending_cents: 300_00, loan_cents: 300_00 });
});

test('the loans reach a month of wage, also when two are given at once, and what is on account does not count', async () => {
  const both = await Promise.all([give(8_000_00, '2027-01-03'), give(8_000_00, '2027-01-03')]);
  expect(both.map(({ status }) => status).sort()).toEqual([201, 422]);
  expect(refusal(both.find(({ status }) => status === 422)!)).toEqual([422, 'Sus préstamos no pueden pasar de un mes de sueldo. Puedes darle hasta $6,400.00.']);
  await work('2027-01-04');
  // $560 are earned.
  expect(refusal(await give(6_960_01, '2027-01-04'))).toEqual([422, 'Sus préstamos no pueden pasar de un mes de sueldo. Puedes darle hasta $6,960.00.']);
  expect((await give(6_960_00, '2027-01-04')).body.loan_cents).toBe(6_400_00);
  expect(refusal(await give(1, '2027-01-04'))).toEqual([422, 'Ya debe un mes de sueldo en préstamos y no tiene más días sin pagar. Por ahora no puedes darle otro adelanto.']);
  expect(await run(sql`select sum(total_cents)::int as total, count(*)::int as n from transactions`)).toEqual([{ total: 14_960_00, n: 2 }]);
});

test('only who can give an advance is told how much, and a manager still reads the loans', async () => {
  await give(1_000_00, '2027-01-03');
  vi.mocked(currentIdentity).mockResolvedValue(await signIn(company, 'manager', [company.project]));
  // The worker is in none of their projects.
  expect(await balance('&given_on=2027-01-06')).toEqual({ data: [], next_cursor: null, pending_cents: 0, earned_cents: 0 });
  await run(sql`insert into employee_projects (id, organization_id, created_by, employee_id, project_id) values (${randomUUID()}, ${company.id}, 'user', ${mason}, ${company.project})`);
  const seen = await balance('&given_on=2027-01-06');
  expect(seen).toMatchObject({ pending_cents: 1_000_00, loan_cents: 1_000_00, deduct_cents: 0 });
  expect(seen).not.toHaveProperty('loan_room_cents');
  vi.mocked(currentIdentity).mockResolvedValue(await signIn(company, 'resident', [company.project]));
  expect((await balance('&given_on=2027-01-06')).error.code).toBe('FORBIDDEN');
});
