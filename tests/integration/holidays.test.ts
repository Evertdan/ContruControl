import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { GET, PUT } from '@/app/api/attendance/route';
import { POST as EXPORT } from '@/app/api/exports/route';
import { GET as READ_RECEIPT } from '@/app/api/payroll-items/[id]/route';
import { POST as CANCEL } from '@/app/api/payroll-periods/[id]/cancel/route';
import { POST as CLOSE } from '@/app/api/payroll-periods/[id]/close/route';
import { POST } from '@/app/api/payroll-periods/route';
import type { Role } from '@/core/shared/permissions';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { siteDays } from '@/db/dashboard';
import { currentIdentity } from '@/lib/server/session';
import { createCompany, reason, signIn } from './fixtures';
import { startStorage } from './storage';

vi.mock('@/lib/server/session', () => ({ currentIdentity: vi.fn(async () => null) }));
// Holidays start in 2027, and no list is of the future.
vi.mock('@/db/transactions', async (original) => ({ ...(await original<typeof import('@/db/transactions')>()), companyDays: async () => ({ today: '2027-12-31', stopped: null }) }));

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
let files: Awaited<ReturnType<typeof startStorage>>;
let company: Awaited<ReturnType<typeof createCompany>>;
let [jose, luis, other] = ['', '', ''];
beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  files = await startStorage();
  for (const [name, value] of Object.entries({ DATABASE_URL: url, ...files.variables })) vi.stubEnv(name, value);
});
beforeEach(async () => {
  company = await createCompany(db);
  other = randomUUID();
  await run(sql`insert into projects (id, organization_id, created_by, client_id, name, location, contract_cents, tax_rate, start_date, execution_days) select ${other}, organization_id, 'user', client_id, 'Otra obra', 'Puebla', 100, 0.16, '2026-01-05', 30 from projects where id = ${company.project}`);
  await run(sql`update organizations set wage_includes_rest = false where id = ${company.id}`);
  [jose, luis] = [await hire('José'), await hire('Luis')];
  await as('admin');
});
afterAll(async () => { await db.$client.end(); files?.stop(); });

const run = async (query: ReturnType<typeof sql>) => (await company.run((tx) => tx.execute(query))).rows;
const as = async (role: Role) => vi.mocked(currentIdentity).mockResolvedValue(await signIn(company, role, [company.project, other]));
/** Without extra hours, as it could be chosen before 2027. */
async function hire(name: string) {
  const id = randomUUID();
  await run(sql`insert into employees (id, organization_id, created_by, name, category, daily_wage_cents) values (${id}, ${company.id}, 'user', ${name}, 'Albañil', 48000)`);
  for (const project of [company.project, other]) await run(sql`insert into employee_projects (id, organization_id, created_by, employee_id, project_id) values (${randomUUID()}, ${company.id}, 'user', ${id}, ${project})`);
  return id;
}
const answerOf = async (response: Promise<Response>) => { const answer = await response; return { status: answer.status, body: await answer.json() }; };
/** January 1, 2027 was a holiday, and a Friday. */
const holiday = '2027-01-01';
const save = (entries: object[], { date = holiday, project = company.project, ...more }: { date?: string; project?: string; reason?: string } = {}) =>
  answerOf(PUT(new Request('https://app.test/', { method: 'PUT', body: JSON.stringify({ project_id: project, date, entries, ...more }) })));
const get = async (query: Record<string, string>) => (await answerOf(GET(new Request(`https://app.test/?${new URLSearchParams(query)}`)))).body;
const day = (employee_id: string, day_fraction: string, is_holiday?: boolean, more: object = {}) => ({ employee_id, day_fraction, is_holiday, ...more });
const send = (body: unknown) => new Request('https://app.test/', { method: 'POST', body: JSON.stringify(body) });
const at = (id: string) => ({ params: Promise.resolve({ id }) });
const pay = async (project_id: string | null, date = holiday) => {
  const { body: draft } = await answerOf(POST(send({ id: randomUUID(), project_id, starts_on: date, ends_on: date })));
  const { status, body } = await answerOf(CLOSE(send({ version: 1, net_cents: draft.net_cents, seen: draft.seen }), at(draft.id)));
  expect(status, JSON.stringify(body.error)).toBe(200);
  return { draft, closed: body };
};
const cancel = (id: string) => answerOf(CANCEL(send({ version: 2 }), at(id)));
const receipt = async (id: string) => (await answerOf(READ_RECEIPT(new Request('https://app.test/'), at(id)))).body;
const costs = async () => Object.fromEntries((await run(sql`select project_id, sum(amount_cents)::int as total from cost_entries group by project_id having sum(amount_cents) <> 0`)).map((one) => [one.project_id === other ? 'other' : 'project', one.total]));

test('a list says who has a holiday, and every place that names the day says it', async () => {
  const saved = await save([day(jose, '0', true), day(luis, '0.5', true)]);
  expect(saved.status).toBe(200);
  expect(saved.body.employees.map(({ saved: one }: { saved: { is_holiday: boolean; day_fraction: string } }) => [one.is_holiday, one.day_fraction])).toEqual([[true, '0'], [true, '0.5']]);
  expect((await run(sql`select summary from audit_log where action = 'attendance.write'`)).map(({ summary }) => summary).sort()).toEqual(['Pasó lista de José del 1 ene 2027: festivo.', 'Pasó lista de Luis del 1 ene 2027: festivo, medio día trabajado.']);
  const week = await get({ project_id: company.project, from: '2026-12-28', to: '2027-01-03' });
  expect(week.employees[0].days).toEqual([expect.objectContaining({ date: holiday, is_holiday: true })]);
  // The same holiday in two projects is one, and it is no absence.
  await save([day(jose, '0', true)], { project: other });
  await save([day(jose, '0')], { date: '2027-01-02' });
  const mine = await get({ employee_id: jose, from: '2026-12-28', to: '2027-01-03' });
  expect(mine.totals).toEqual({ full_days: 0, half_days: 0, absences: 1, holidays: 1, overtime_hours: '0' });
  const [today] = (await company.run((tx) => siteDays(tx, holiday, { projectId: company.project }))).filter(({ id }) => id === company.project);
  expect(today).toMatchObject({ expected: 2, present: 1, absent: [], on_holiday: 1 });
});

test('before 2027 there are no holidays, neither in the list nor in the database', async () => {
  const { status, body } = await save([day(jose, '1', true)], { date: '2026-12-25' });
  expect([status, body.error.fields]).toEqual([422, { [jose]: '«Festivo» solo se puede marcar desde el 1 ene 2027. Quítalo de José.' }]);
  expect((await save([day(jose, '1', false)], { date: '2026-12-25' })).status).toBe(200);
  expect(await reason(run(sql`update attendance set is_holiday = true`))).toMatch(/attendance_holiday_by_law/);
});

test('an old app, which does not know holidays, neither loses nor changes them', async () => {
  await save([day(jose, '0', true), day(luis, '1')]);
  const same = await save([day(jose, '0'), day(luis, '1')]);
  expect([same.status, same.body.employees[0].saved]).toEqual([200, expect.objectContaining({ version: 1, is_holiday: true })]);
  const changed = await save([day(jose, '1', undefined, { version: 1 })], { reason: 'Sí vino' });
  expect(changed.body.employees[0].saved).toMatchObject({ version: 2, day_fraction: '1', is_holiday: true });
  // Another list says something else: both are compared.
  const clash = await save([day(jose, '1', false)]);
  expect([clash.status, clash.body.error.code, clash.body.error.current.employees[0].saved.is_holiday]).toEqual([409, 'VERSION_CONFLICT', true]);
  const removed = await save([day(jose, '1', false, { version: 2 })], { reason: 'No era festivo' });
  expect(removed.body.employees[0].saved).toMatchObject({ version: 3, is_holiday: false });
});

test('from 2027 anybody has extra hours, and before only who was paid for them', async () => {
  expect((await get({ project_id: company.project, date: holiday })).employees[0].pays_overtime).toBe(true);
  expect((await save([day(jose, '1', false, { overtime_hours: '2' })])).status).toBe(200);
  expect((await save([day(jose, '1', false, { overtime_hours: '2' })], { date: '2026-12-31' })).body.error.fields).toEqual({ [jose]: 'José no cobra horas extra. Deja 0.' });
  expect((await save([day(luis, '0', true, { overtime_hours: '2' })])).body.error.fields).toEqual({ [luis]: 'Marcaste que Luis no trabajó el festivo. Quita las horas extra.' });
  await save([day(luis, '1')]);
  expect((await pay(company.project)).closed.employees.map(({ pay: one }: { pay: { gross_cents: number } }) => one.gross_cents)).toEqual([480_00 + 80_00 + 240_00, 560_00]);
});

test('the receipt has the holiday that was not worked and the one that was, and the period counts them', async () => {
  await save([day(jose, '0', true), day(luis, '1', true)]);
  const { draft, closed } = await pay(company.project);
  const expected = [{ name: 'José', holidays: { unworked: '1', worked: '0' }, pay: { full_days: 0, gross_cents: 560_00 } }, { name: 'Luis', holidays: { unworked: '0', worked: '1' }, pay: { full_days: 1, gross_cents: 480_00 + 960_00 + 80_00 } }];
  expect([draft.employees, closed.employees]).toMatchObject([expected, expected]);
  const [first, second] = [await receipt(closed.employees[0].id), await receipt(closed.employees[1].id)];
  const rest = { kind: 'rest', quantity: '1', rate_cents: 80_00, amount_cents: 80_00 };
  expect(first.lines).toEqual([{ kind: 'holiday', quantity: '1', rate_cents: 480_00, amount_cents: 480_00 }, rest]);
  expect(second.lines).toEqual([{ kind: 'full', quantity: '1', rate_cents: 480_00, amount_cents: 480_00 }, { kind: 'holiday_worked', quantity: '1', rate_cents: 960_00, amount_cents: 960_00 }, rest]);
  expect(first.days).toEqual([expect.objectContaining({ day_fraction: '0', is_holiday: true })]);
  expect(await run(sql`select day_cents::int as day, holiday_cents::int as holiday from payroll_item_days order by holiday`)).toEqual([{ day: 480_00, holiday: 0 }, { day: 480_00, holiday: 960_00 }]);
  const exported = await EXPORT(send({ type: 'payroll', format: 'csv', filters: { period_id: closed.id } }));
  expect((await exported.text()).trim().split('\r\n').slice(0, 3)).toEqual([expect.stringMatching(/,Estado,Festivos,Festivos trabajados$/), expect.stringMatching(/^José,.*,1,0$/), expect.stringMatching(/^Luis,.*,0,1$/)]);
});

test('a holiday that two projects mark is paid once, and cancelling that receipt does not lose it', async () => {
  for (const project of [company.project, other]) await save([day(jose, '0', true), day(luis, '0')], { project });
  const first = await pay(company.project);
  expect((await pay(other)).closed.net_cents).toBe(0);
  expect(await costs()).toEqual({ project: 560_00 });
  expect((await cancel(first.closed.id)).status).toBe(200);
  expect(await costs()).toEqual({});
  // The other project marked it too, and its receipt is closed: it is charged there.
  expect((await pay(company.project)).closed.net_cents).toBe(560_00);
  expect(await costs()).toEqual({ other: 560_00 });
});

test('a holiday that another project marks late pays what was missing, once', async () => {
  await save([day(jose, '1'), day(luis, '0')]);
  const first = await pay(company.project);
  expect(first.closed.net_cents).toBe(560_00);
  await save([day(jose, '0', true), day(luis, '0')], { project: other });
  const late = await pay(other);
  expect(late.closed.net_cents).toBe(960_00);
  expect((await receipt(late.closed.employees[0].id)).lines).toEqual([{ kind: 'overtime_difference', quantity: '1', rate_cents: 960_00, amount_cents: 960_00, date: holiday, is_other_project: true }]);
  expect(await costs()).toEqual({ project: 560_00 + 960_00 });
  expect((await cancel(first.closed.id)).body.error.message).toContain('ya pagó una diferencia de estos días');
});

test('a payroll of other days does not pay a holiday that a list still unpaid says was worked', async () => {
  await save([day(jose, '0', true), day(luis, '0')]);
  await save([day(jose, '1'), day(luis, '0')], { project: other });
  expect((await pay(company.project)).closed.net_cents).toBe(0);
  await save([day(jose, '1'), day(luis, '0')], { date: '2027-01-02' });
  expect((await pay(company.project, '2027-01-02')).closed.net_cents).toBe(560_00);
  expect((await pay(other)).closed.net_cents).toBe(1_520_00);
  expect(await costs()).toEqual({ project: 560_00, other: 1_520_00 });
});
