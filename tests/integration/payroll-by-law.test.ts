import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { GET as READ_RECEIPT } from '@/app/api/payroll-items/[id]/route';
import { POST as CANCEL } from '@/app/api/payroll-periods/[id]/cancel/route';
import { POST as CLOSE } from '@/app/api/payroll-periods/[id]/close/route';
import { GET as READ } from '@/app/api/payroll-periods/[id]/route';
import { POST } from '@/app/api/payroll-periods/route';
import { GET as ADVANCES } from '@/app/api/salary-advances/route';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { currentIdentity } from '@/lib/server/session';
import { createCompany, reason, signIn } from './fixtures';

vi.mock('@/lib/server/session', () => ({ currentIdentity: vi.fn(async () => null) }));
// The first law is of 2027, and only a period that already ended is closed.
vi.mock('@/db/transactions', async (original) => ({ ...(await original<typeof import('@/db/transactions')>()), companyDays: async () => ({ today: '2027-12-31', stopped: null }) }));

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
let company: Awaited<ReturnType<typeof createCompany>>;
let [jose, other] = ['', ''];
beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  vi.stubEnv('DATABASE_URL', url);
});
beforeEach(async () => {
  company = await createCompany(db);
  [jose, other] = [randomUUID(), randomUUID()];
  await run(sql`insert into projects (id, organization_id, created_by, client_id, name, location, contract_cents, tax_rate, start_date, execution_days) select ${other}, organization_id, 'user', client_id, 'Otra obra', 'Puebla', 100, 0.16, '2026-01-05', 30 from projects where id = ${company.project}`);
  await addWorker(jose, 'José');
  await includesRest(true);
  vi.mocked(currentIdentity).mockResolvedValue(await signIn(company, 'accountant'));
});
afterAll(() => db.$client.end());

const run = async (query: ReturnType<typeof sql>) => (await company.run((tx) => tx.execute(query))).rows;
const addWorker = (id: string, name: string) => run(sql`insert into employees (id, organization_id, created_by, name, category, daily_wage_cents) values (${id}, ${company.id}, 'user', ${name}, 'Albañil', 48000)`);
const includesRest = (answer: boolean | null) => run(sql`update organizations set wage_includes_rest = ${answer} where id = ${company.id}`);
const answerOf = async (response: Promise<Response>) => { const answer = await response; return { status: answer.status, body: await answer.json() }; };
const send = (body: unknown) => new Request('https://app.test/', { method: 'POST', body: JSON.stringify(body) });
const at = (id: string) => ({ params: Promise.resolve({ id }) });
const open = async (starts_on: string, ends_on: string, project_id: string | null = null) => (await answerOf(POST(send({ id: randomUUID(), project_id, starts_on, ends_on })))).body;
const read = async (id: string) => (await answerOf(READ(new Request('https://app.test/'), at(id)))).body;
const receipt = async (id: string) => (await answerOf(READ_RECEIPT(new Request('https://app.test/'), at(id)))).body;
const closeAs = ({ id, net_cents, seen }: { id: string; net_cents: number; seen: string }) => answerOf(CLOSE(send({ version: 1, net_cents, seen }), at(id)));
const cancel = (id: string) => answerOf(CANCEL(send({ version: 2 }), at(id)));
const pay = async (...period: Parameters<typeof open>) => { const { status, body } = await closeAs(await open(...period)); expect(status).toBe(200); return body; };
const balance = async () => (await answerOf(ADVANCES(new Request(`https://app.test/?employee_id=${jose}`)))).body;
const earned = async () => (await balance()).earned_cents;
type Day = { id?: string; who?: string; project?: string; fraction?: string; wage?: number; overtime?: string; rate?: number };
/** January 4, 2027 is a Monday. At $480 the hour is $120 at double and $180 at triple. */
const work = (day: string, { id = randomUUID(), who = jose, project = company.project, fraction = '1', wage = 480_00, overtime = '0', rate = 0 }: Day = {}) =>
  run(sql`insert into attendance (id, organization_id, created_by, employee_id, project_id, work_date, day_fraction, daily_wage_cents, overtime_hours, overtime_rate_cents) values (${id}, ${company.id}, 'user', ${who}, ${project}, ${day}, ${fraction}::numeric, ${wage}, ${overtime}::numeric, ${rate})`);
/** What the projects were charged, without what was cancelled. */
const costs = async () => Object.fromEntries((await run(sql`select project_id, sum(amount_cents)::int as total from cost_entries group by project_id having sum(amount_cents) <> 0`)).map((one) => [one.project_id === other ? 'other' : 'project', one.total]));
const paidDays = () => run(sql`select a.work_date::text as day, d.day_cents::int as worked, d.rest_cents::int as rest, d.double_cents::int as double, d.triple_cents::int as triple, d.difference_cents::int as difference from payroll_item_days d join attendance a on a.id = d.attendance_id order by d.created_at, a.work_date`);

test('José is paid $6,720 in two weeks, and his receipt says why', async () => {
  for (const day of [12, 13, 14, 15, 16, 18, 19, 20, 21, 22, 23, 25]) await work(`2027-01-${day}`, day < 15 ? { overtime: '2' } : {});
  await work('2027-01-26', { fraction: '0.5' });
  const draft = await open('2027-01-12', '2027-01-26');
  expect([draft.net_cents, await earned()]).toEqual([6_720_00, 6_720_00]);
  const { body } = await closeAs(draft);
  expect(body.employees).toMatchObject([{ pay: { full_days: 12, half_days: 1, overtime_hours: '6', gross_cents: 6_720_00 } }]);
  expect((await receipt(body.employees[0].id)).lines).toEqual([
    { kind: 'full', quantity: '12', rate_cents: 480_00, amount_cents: 5_760_00 }, { kind: 'half', quantity: '1', rate_cents: 480_00, amount_cents: 240_00 }, { kind: 'overtime_double', quantity: '6', rate_cents: 120_00, amount_cents: 720_00 },
  ]);
  expect([await costs(), await earned()]).toEqual([{ project: 6_720_00 }, 0]);
});

test('a Sunday that was worked is named before and after closing, only from 2027', async () => {
  await work('2026-12-27');
  for (const day of ['2027-01-09', '2027-01-10', '2027-01-17']) await work(day, day === '2027-01-17' ? { fraction: '0' } : {});
  await work('2027-01-10', { project: other, fraction: '0' });
  const draft = await open('2027-01-09', '2027-01-17');
  expect(draft.employees.map(({ sundays }: { sundays?: string[] }) => sundays)).toEqual([['2027-01-10']]);
  const { body } = await closeAs(draft);
  expect(body.employees.map(({ sundays }: { sundays?: string[] }) => sundays)).toEqual([['2027-01-10']]);
  // It changes no amount: the accountant looks at it.
  expect(body.net_cents).toBe(2 * 480_00);
  const old = await open('2026-12-27', '2026-12-27');
  expect(old.employees[0]).not.toHaveProperty('sundays');
  expect((await closeAs(old)).body.employees[0]).not.toHaveProperty('sundays');
});

test('the week adds the hours of all the projects, also when only one of them is paid', async () => {
  await work('2027-01-04', { project: other, overtime: '4' });
  await work('2027-01-05', { project: other, overtime: '4' });
  await work('2027-01-06', { overtime: '3' });
  await work('2027-01-11', { overtime: '1' }); // another week
  const whole = await open('2027-01-04', '2027-01-11');
  expect(whole.net_cents).toBe(4 * 480_00 + 10 * 120_00 + 2 * 180_00);
  const mine = await pay('2027-01-06', '2027-01-06', company.project);
  expect(mine.net_cents).toBe(480_00 + 120_00 + 2 * 180_00);
  expect((await receipt(mine.employees[0].id)).lines.slice(1)).toEqual([{ kind: 'overtime_double', quantity: '1', rate_cents: 120_00, amount_cents: 120_00 }, { kind: 'overtime_triple', quantity: '2', rate_cents: 180_00, amount_cents: 360_00 }]);
  const rest = await pay('2027-01-04', '2027-01-11');
  expect(mine.net_cents + rest.net_cents).toBe(whole.net_cents);
  expect(await costs()).toEqual({ project: 960_00 + 600_00, other: 2 * 480_00 + 8 * 120_00 });
});

test('a week that crosses the year pays each day by its own rules, and one of 2026 stays as it was', async () => {
  await includesRest(false);
  await work('2026-12-30', { overtime: '9', rate: 50_00 });
  await work('2027-01-01', { overtime: '9', rate: 50_00 });
  const body = await pay('2026-12-28', '2027-01-03');
  const lines = (await receipt(body.employees[0].id)).lines;
  expect(lines).toEqual([
    { kind: 'full', quantity: '2', rate_cents: 480_00, amount_cents: 960_00 }, { kind: 'overtime', quantity: '9', rate_cents: 50_00, amount_cents: 450_00 },
    { kind: 'rest', quantity: '1', rate_cents: 80_00, amount_cents: 80_00 }, { kind: 'overtime_double', quantity: '9', rate_cents: 120_00, amount_cents: 1_080_00 },
  ]);
  expect(await paidDays()).toEqual([{ day: '2027-01-01', worked: 480_00, rest: 80_00, double: 1_080_00, triple: 0, difference: 0 }]);
  // Without an answer about the rest, 2026 is still paid.
  await includesRest(null);
  await work('2026-12-21', { overtime: '12', rate: 50_00 });
  const old = await pay('2026-12-21', '2026-12-26');
  expect([old.net_cents, (await receipt(old.employees[0].id)).lines]).toEqual([1_080_00, [{ kind: 'full', quantity: '1', rate_cents: 480_00, amount_cents: 480_00 }, { kind: 'overtime', quantity: '12', rate_cents: 50_00, amount_cents: 600_00 }]]);
  expect(await paidDays()).toHaveLength(1);
});

test('the rest that is not included is split among the projects to the cent, and what the worker has of their own rules', async () => {
  await includesRest(false);
  const ana = randomUUID();
  await addWorker(ana, 'Ana');
  await run(sql`update employees set wage_includes_rest = true where id = ${ana}`);
  await work('2027-01-04', { who: ana });
  for (const [day, project] of [['04', company.project], ['05', other], ['06', company.project], ['07', other]] as const) await work(`2027-01-${day}`, { project, wage: 400_01 });
  const body = await pay('2027-01-04', '2027-01-09');
  // $1,600.04 / 6 = $266.67.
  expect(body.employees.map((one: { pay: { gross_cents: number } }) => one.pay.gross_cents)).toEqual([480_00, 1_600_04 + 266_67]);
  expect(await costs()).toEqual({ project: 480_00 + 800_02 + 133_34, other: 800_02 + 133_33 });
});

/** Closes Tuesday with 9 extra hours at double, and then a list of Monday arrives with 2 in the other project. */
const lateList = async () => {
  await work('2027-01-05', { overtime: '9' });
  const first = await pay('2027-01-05', '2027-01-05', company.project);
  expect(first.net_cents).toBe(480_00 + 9 * 120_00);
  await work('2027-01-04', { project: other, overtime: '2' });
  return first;
};

test('a late list that sends paid hours to the triple pays the difference once', async () => {
  await lateList();
  const draft = await open('2027-01-04', '2027-01-04', other);
  const total = 480_00 + 2 * 120_00 + 2 * 60_00;
  expect([draft.net_cents, await earned()]).toEqual([total, total]);
  const difference = { kind: 'overtime_difference', quantity: '1', rate_cents: 120_00, amount_cents: 120_00, date: '2027-01-05', is_other_project: true };
  expect(draft.employees[0].differences).toEqual([difference]);
  const closed = await closeAs(draft);
  expect((await receipt(closed.body.employees[0].id)).lines).toEqual([
    { kind: 'full', quantity: '1', rate_cents: 480_00, amount_cents: 480_00 }, { kind: 'overtime_double', quantity: '2', rate_cents: 120_00, amount_cents: 240_00 }, difference,
  ]);
  // The difference is a cost of the project where those hours were worked.
  expect(await costs()).toEqual({ project: 480_00 + 9 * 120_00 + 120_00, other: 480_00 + 240_00 });
  expect(await closeAs(draft)).toEqual(closed); // the answer was lost
  await work('2027-01-06', { overtime: '1' });
  expect((await pay('2027-01-04', '2027-01-09')).net_cents).toBe(480_00 + 180_00);
  expect((await paidDays()).map((one) => one.difference)).toEqual([0, 0, 120_00, 0]);
});

test('a late list that is not paid yet corrects nothing in the payroll of another project', async () => {
  await lateList();
  await work('2027-01-06');
  expect((await pay('2027-01-06', '2027-01-06', company.project)).net_cents).toBe(480_00);
  expect((await pay('2027-01-04', '2027-01-04', other)).net_cents).toBe(480_00 + 2 * 120_00 + 2 * 60_00);
});

test('of two projects in one day, the list that was saved first takes its hours first', async () => {
  await work('2027-01-05', { id: 'ffffffff-ffff-4fff-8fff-ffffffffffff', project: other, fraction: '0.5', overtime: '9' });
  await work('2027-01-05', { id: '00000000-0000-4000-8000-000000000001', fraction: '0.5', overtime: '1' });
  await pay('2027-01-05', '2027-01-05');
  expect(await costs()).toEqual({ other: 240_00 + 9 * 120_00, project: 240_00 + 180_00 });
});

test('each day that is corrected has its line, and in a payroll of every project none is of another one', async () => {
  await work('2027-01-05', { overtime: '5' });
  await work('2027-01-06', { project: other, overtime: '4' });
  await pay('2027-01-05', '2027-01-06');
  await work('2027-01-04', { overtime: '9' });
  const draft = await open('2027-01-04', '2027-01-04');
  const lines = [['2027-01-05', 300_00], ['2027-01-06', 240_00]].map(([date, amount]) => ({ kind: 'overtime_difference', quantity: '1', rate_cents: amount, amount_cents: amount, date }));
  expect(draft.employees[0].differences).toEqual(lines);
  const { body } = await closeAs(draft);
  expect((await receipt(body.employees[0].id)).lines.slice(-2)).toEqual(lines);
});

test('a manager reads a difference of a project out of reach without knowing which one it is', async () => {
  const [hidden, late] = [randomUUID(), randomUUID()];
  await work('2027-01-05', { id: hidden, project: other, overtime: '9' });
  const before = await pay('2027-01-05', '2027-01-05', other);
  await work('2027-01-04', { id: late, overtime: '2' });
  const asAccountant = await currentIdentity();
  const manager = await signIn(company, 'manager', [company.project]);
  const draft = await open('2027-01-04', '2027-01-04', company.project);
  const difference = { kind: 'overtime_difference', quantity: '1', rate_cents: 120_00, amount_cents: 120_00, date: '2027-01-05', is_other_project: true };
  const amounts = { full_days: 1, half_days: 0, overtime_hours: '2', gross_cents: 840_00, deductions_cents: 0, net_cents: 840_00 };
  const person = { employee_id: jose, name: 'José', category: 'Albañil', missing_days: [], signed_at: null, paid_at: null };
  /** Neither the name nor any id of the other project, its receipt or its list. */
  const isHidden = (answer: object) => { for (const secret of [other, 'Otra obra', hidden, before.id, before.employees[0].id]) expect(JSON.stringify(answer)).not.toContain(secret); };
  vi.mocked(currentIdentity).mockResolvedValue(manager);
  const seen = await read(draft.id);
  expect(seen.employees).toEqual([{ ...person, id: null, pay: { ...amounts, pending_advances_cents: 0 }, differences: [difference] }]);
  const owed = await balance();
  expect(owed).toEqual({ data: [], next_cursor: null, pending_cents: 0, earned_cents: 840_00 });
  vi.mocked(currentIdentity).mockResolvedValue(asAccountant);
  const { body: closed } = await closeAs(draft);
  vi.mocked(currentIdentity).mockResolvedValue(manager);
  const period = await read(draft.id);
  expect(period.employees).toEqual([{ ...person, id: closed.employees[0].id, pay: amounts }]);
  const paper = await receipt(closed.employees[0].id);
  expect(paper).toMatchObject({ ...amounts, project_name: 'Casa de prueba' });
  expect(paper.days).toEqual([{ date: '2027-01-04', project_name: 'Casa de prueba', day_fraction: '1', overtime_hours: '2', daily_wage_cents: 480_00, overtime_rate_cents: 0 }]);
  expect(paper.lines.at(-1)).toEqual(difference);
  for (const answer of [seen, owed, period, paper]) isHidden(answer);
  expect((await answerOf(READ_RECEIPT(new Request('https://app.test/'), at(before.employees[0].id)))).status).toBe(404);
});

test('a difference that appears after looking at the draft stops the closing', async () => {
  await work('2027-01-05', { overtime: '9' });
  await pay('2027-01-05', '2027-01-05');
  await work('2027-01-06');
  await run(sql`insert into salary_advances (id, organization_id, created_by, employee_id, amount_cents, given_on) values (${randomUUID()}, ${company.id}, 'user', ${jose}, 900000, '2027-01-01')`);
  const draft = await open('2027-01-04', '2027-01-06');
  await work('2027-01-04', { overtime: '2' });
  // The advance takes everything, so the total is still $0.
  const { status, body } = await closeAs(draft);
  expect([draft.net_cents, status, body.error.code, body.error.current.employees[0].pay]).toEqual([0, 409, 'VERSION_CONFLICT', expect.objectContaining({ gross_cents: 2 * 480_00 + 2 * 120_00 + 2 * 60_00, net_cents: 0 })]);
});

test('cancelling gives the difference back to pay it again, and what it corrects is not cancelled before', async () => {
  const first = await lateList();
  const second = await pay('2027-01-04', '2027-01-04');
  const refused = await cancel(first.id);
  expect([refused.status, refused.body.error]).toEqual([409, expect.objectContaining({ code: 'INVALID_TRANSITION', message: expect.stringContaining('Cancela primero ese periodo') })]);
  expect((await cancel(second.id)).status).toBe(200);
  expect(await costs()).toEqual({ project: 480_00 + 9 * 120_00 });
  const again = await pay('2027-01-04', '2027-01-04');
  expect(again.net_cents).toBe(second.net_cents);
  // Without any of them, everything is paid as if it was the first time.
  for (const { id } of [again, first]) expect((await cancel(id)).status).toBe(200);
  expect(await costs()).toEqual({});
  const all = await pay('2027-01-04', '2027-01-09');
  expect(all.net_cents).toBe(first.net_cents + second.net_cents);
  expect((await receipt(all.employees[0].id)).lines.map(({ kind }: { kind: string }) => kind)).toEqual(['full', 'overtime_double', 'overtime_triple']);
});

test('two late lists of a day, closed at once, pay a difference one time', async () => {
  await work('2027-01-05', { overtime: '9' });
  await pay('2027-01-05', '2027-01-05', company.project);
  await work('2027-01-04', { project: other, fraction: '0.5', overtime: '2' });
  await work('2027-01-04', { fraction: '0.5', overtime: '1' });
  const drafts = [await open('2027-01-04', '2027-01-04', other), await open('2027-01-04', '2027-01-04', company.project)];
  await Promise.all(drafts.map(closeAs));
  for (const { id } of drafts) if ((await read(id)).status === 'draft') expect((await closeAs(await read(id))).status).toBe(200);
  expect((await paidDays()).reduce((all, one) => all + Number(one.difference), 0)).toBe(3 * 60_00);
});

test('receipts of the same date never correct each other, and one from before these rules leaves no difference', async () => {
  const id = (first: string) => `${first}${randomUUID().slice(1)}`;
  // The last one that is paid has the lowest id.
  await work('2027-01-05', { id: id('f'), fraction: '0.5', overtime: '9' });
  await pay('2027-01-05', '2027-01-05', company.project);
  await work('2027-01-05', { id: id('0'), project: other, fraction: '0.5', overtime: '2' });
  expect((await pay('2027-01-05', '2027-01-05', other)).net_cents).toBe(240_00 + 360_00);
  await work('2027-01-06');
  expect((await pay('2027-01-06', '2027-01-06')).net_cents).toBe(480_00);
  // Another week: it was paid when no receipt kept this.
  const [period, item] = [randomUUID(), randomUUID()];
  await run(sql`insert into payroll_periods (id, organization_id, created_by, starts_on, ends_on, status) values (${period}, ${company.id}, 'user', '2027-01-12', '2027-01-12', 'closed')`);
  await run(sql`insert into payroll_items (id, organization_id, created_by, period_id, employee_id, full_days, half_days, overtime_hours, gross_cents, net_cents) values (${item}, ${company.id}, 'user', ${period}, ${jose}, 1, 0, 9, 48000, 48000)`);
  await work('2027-01-12', { overtime: '9' });
  await run(sql`update attendance set payroll_item_id = ${item} where work_date = '2027-01-12'`);
  await work('2027-01-11', { overtime: '2' });
  expect((await pay('2027-01-11', '2027-01-11')).net_cents).toBe(480_00 + 240_00);
});

test('without an answer about the rest the draft is shown and does not close, unless each worker has their own', async () => {
  await includesRest(null);
  await work('2027-01-04');
  const draft = await open('2027-01-04', '2027-01-04');
  expect(draft).toMatchObject({ net_cents: 480_00, needs_rest_answer: true });
  expect(await balance()).toMatchObject({ earned_cents: 480_00, needs_rest_answer: true });
  const { status, body } = await closeAs(draft);
  expect([status, body.error]).toEqual([409, expect.objectContaining({ code: 'INVALID_TRANSITION', message: expect.stringContaining('«Jornada y descanso»') })]);
  expect([await costs(), await paidDays()]).toEqual([{}, []]);
  await run(sql`update employees set wage_includes_rest = false where id = ${jose}`);
  const answered = await read(draft.id);
  expect([answered.net_cents, answered.needs_rest_answer]).toEqual([560_00, undefined]);
  expect(await balance()).toEqual({ data: [], next_cursor: null, pending_cents: 0, earned_cents: 560_00 });
  expect((await closeAs(answered)).status).toBe(200);
});

test('what was paid for each day never changes, and nobody else sees it', async () => {
  await work('2027-01-04');
  await pay('2027-01-04', '2027-01-04');
  for (const change of [sql`update payroll_item_days set difference_cents = 1`, sql`delete from payroll_item_days`]) expect(await reason(run(change))).toBe('IMMUTABLE_RECORD');
  const others = await createCompany(db);
  expect((await others.run((tx) => tx.execute(sql`select 1 from payroll_item_days`))).rows).toEqual([]);
});
