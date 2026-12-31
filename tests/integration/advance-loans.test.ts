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
const clock = vi.hoisted(() => ({ today: '' }));
vi.mock('@/db/transactions', async (original) => ({ ...(await original<typeof import('@/db/transactions')>()), companyDays: async () => ({ today: clock.today, stopped: null }) }));

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
let company: Awaited<ReturnType<typeof createCompany>>;
let mason = '';
beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  vi.stubEnv('DATABASE_URL', url);
});
beforeEach(async () => {
  clock.today = '2027-12-31';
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
const workIn = async (project: string, days: string[]) => { for (const day of days) await run(sql`insert into attendance (id, organization_id, created_by, employee_id, project_id, work_date, day_fraction, daily_wage_cents) values (${randomUUID()}, ${company.id}, 'user', ${mason}, ${project}, ${day}, 1, 48000)`); };
const work = (...days: string[]) => workIn(company.project, days);
/** January 4, 2027 is a Monday. Six days are $2,880, and $3,360 with the rest. */
const firstWeek = ['04', '05', '06', '07', '08', '09'].map((day) => `2027-01-${day}`);
const secondWeek = ['11', '12', '13', '14', '15', '16'].map((day) => `2027-01-${day}`);
const asked = (amount_cents: number, given_on: string) => ({ id: randomUUID(), employee_id: mason, amount_cents, given_on, payment_method: 'cash' });
const give = (amount: number, day: string) => answerOf(GIVE(send(asked(amount, day))));
const open = async (starts_on: string, ends_on: string, project_id: string | null = null) => (await answerOf(POST(send({ id: randomUUID(), project_id, starts_on, ends_on })))).body;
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

test('an advance registered before 2027 is still taken whole, also from a period that ended before', async () => {
  await work('2026-12-21', ...firstWeek);
  clock.today = '2026-12-31';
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
  // Five days, $2,800, and only two of them until that day: they back $1,120, and the rest is taken as a loan.
  const draft = await open('2027-01-04', '2027-01-09');
  expect(payOf(draft)).toMatchObject({ gross_cents: 2_800_00, deductions_cents: 1_120_00 + 137_19, pending_advances_cents: 742_81 });
  // They agreed to less: what is on account goes first.
  const closed = await close({ ...draft, net_cents: 2_800_00 - 1_130_00 }, [1_130_00]);
  expect([closed.status, payOf(closed.body)]).toEqual([200, expect.objectContaining({ deductions_cents: 1_130_00 })]);
  expect(await balance()).toMatchObject({ pending_cents: 870_00, loan_cents: 870_00, deduct_cents: 0 });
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

test('days that were already paid no longer back an advance: the next week takes it as a loan', async () => {
  await work(...firstWeek);
  expect((await give(3_360_00, '2027-01-11')).body.loan_cents).toBe(0);
  const first = await close(await open('2027-01-04', '2027-01-09'));
  expect(payOf(first.body)).toMatchObject({ deductions_cents: 0, net_cents: 3_360_00 });
  // It counts for the month of wage, though it was not saved as a loan.
  expect(await balance('&given_on=2027-01-11')).toMatchObject({ pending_cents: 3_360_00, loan_cents: 3_360_00, on_account_room_cents: 0, loan_room_cents: 11_040_00 });
  expect(refusal(await give(11_040_01, '2027-01-11'))).toEqual([422, 'Sus préstamos no pueden pasar de un mes de sueldo. Puedes darle hasta $11,040.00.']);
  await work(...secondWeek);
  // Monday is $560 with its rest, and was worked when the money was given. Of the other $2,800, $164.64.
  expect(await balance('&given_on=2027-01-11')).toMatchObject({ loan_cents: 2_800_00, deduct_cents: 724_64, on_account_room_cents: 0, loan_room_cents: 11_600_00 });
  const draft = await open('2027-01-11', '2027-01-16');
  expect(payOf(draft)).toMatchObject({ gross_cents: 3_360_00, deductions_cents: 724_64, net_cents: 2_635_36, pending_advances_cents: 2_635_36 });
  const { body } = await close(draft);
  expect(await receipt(body)).toMatchObject({ deductions_cents: 724_64, net_cents: 2_635_36, pending_advances_cents: 2_635_36 });
  expect(await run(sql`select loan_cents::int as loan from salary_advances`)).toEqual([{ loan: 0 }]);
});

test('an advance after a closed payroll is a loan, and one that was agreed to $0 becomes one', async () => {
  await work(...firstWeek, ...secondWeek);
  expect((await give(1_000_00, '2027-01-09')).body.loan_cents).toBe(0);
  const draft = await open('2027-01-04', '2027-01-09');
  expect(payOf(draft)).toMatchObject({ deductions_cents: 1_000_00 });
  expect((await close({ ...draft, net_cents: 3_360_00 }, [0])).status).toBe(200);
  // Its days are paid: they back neither the first one nor another.
  expect((await give(500_00, '2027-01-09')).body.loan_cents).toBe(500_00);
  expect(payOf(await open('2027-01-11', '2027-01-16'))).toMatchObject({ deductions_cents: 164_64, pending_advances_cents: 1_335_36 });
});

test('days corrected to absent no longer back an advance', async () => {
  await work(...firstWeek);
  expect((await give(1_680_00, '2027-01-06')).body.loan_cents).toBe(0);
  await run(sql`update attendance set day_fraction = 0 where work_date in ('2027-01-05', '2027-01-06')`);
  // Four days, $2,240: Monday backs $560, and the minimum of the four is $1,874.14.
  expect(payOf(await open('2027-01-04', '2027-01-09'))).toMatchObject({ gross_cents: 2_240_00, deductions_cents: 560_00 + 109_75, pending_advances_cents: 1_010_25 });
  expect(await balance('&given_on=2027-01-06')).toMatchObject({ loan_cents: 1_120_00, loan_room_cents: 13_280_00 });
});

test('an advance dated in 2026 and registered in 2027 follows the new rules, also in a period of both years', async () => {
  await work('2026-12-29', '2026-12-31', '2027-01-01', '2027-01-02');
  clock.today = '2027-01-15';
  // The two days of 2026 are $960, without rest.
  expect(refusal(await give(20_000_00, '2026-12-31'))).toEqual([422, 'Sus préstamos no pueden pasar de un mes de sueldo. Puedes darle hasta $15,360.00.']);
  expect((await give(1_500_00, '2026-12-31')).body.loan_cents).toBe(540_00);
  expect(payOf(await open('2026-12-28', '2026-12-30'))).toMatchObject({ gross_cents: 480_00, deductions_cents: 0, pending_advances_cents: 1_500_00 });
  // The days of 2027 are $1,120, over a minimum of $937.07: 30 % is $54.87.
  expect(payOf(await open('2026-12-28', '2027-01-02'))).toMatchObject({ gross_cents: 2_080_00, deductions_cents: 960_00 + 54_87, pending_advances_cents: 485_13 });
});

test('each payroll of a week takes on account only what its own days back', async () => {
  const other = randomUUID();
  await run(sql`insert into projects (id, organization_id, created_by, client_id, name, location, contract_cents, tax_rate, start_date, execution_days) select ${other}, organization_id, 'user', client_id, 'Otra obra', 'Puebla', 100, 0.16, '2026-01-05', 30 from projects where id = ${company.project}`);
  await work(...firstWeek.slice(0, 3));
  await workIn(other, firstWeek.slice(3));
  expect((await give(1_120_00, '2027-01-05')).body.loan_cents).toBe(0);
  // Who only sees the other project reads what its days would return, and no loan: the days of the first one back it.
  await run(sql`insert into employee_projects (id, organization_id, created_by, employee_id, project_id) values (${randomUUID()}, ${company.id}, 'user', ${mason}, ${other})`);
  vi.mocked(currentIdentity).mockResolvedValue(await signIn(company, 'manager', [other]));
  const seen = await balance();
  expect([seen.pending_cents, seen.earned_cents, seen.deduct_cents, seen.loan_cents]).toEqual([1_120_00, 1_680_00, 82_32, undefined]);
  vi.mocked(currentIdentity).mockResolvedValue(await signIn(company, 'accountant'));
  const later = await close(await open('2027-01-04', '2027-01-09', other));
  expect(payOf(later.body)).toMatchObject({ gross_cents: 1_680_00, deductions_cents: 82_32 });
  expect(payOf(await open('2027-01-04', '2027-01-09', company.project))).toMatchObject({ gross_cents: 1_680_00, deductions_cents: 1_037_68, pending_advances_cents: 0 });
});

test('the same id with less money than its loan is another advance', async () => {
  const one = asked(1_000_00, '2027-01-03');
  expect((await answerOf(GIVE(send(one)))).body.loan_cents).toBe(1_000_00);
  const { status, body } = await answerOf(GIVE(send({ ...one, amount_cents: 500_00 })));
  expect([status, body.error.code]).toEqual([409, 'IDEMPOTENCY_CONFLICT']);
});
