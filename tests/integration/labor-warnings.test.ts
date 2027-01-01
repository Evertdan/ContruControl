import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { GET, PUT } from '@/app/api/attendance/route';
import type { Role } from '@/core/shared/permissions';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { currentIdentity } from '@/lib/server/session';
import { createCompany, signIn } from './fixtures';

vi.mock('@/lib/server/session', () => ({ currentIdentity: vi.fn(async () => null) }));
// The limits start in 2027, and no list is of the future.
vi.mock('@/db/transactions', async (original) => ({ ...(await original<typeof import('@/db/transactions')>()), companyDays: async () => ({ today: '2028-12-31', stopped: null }) }));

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
  await run(sql`insert into employees (id, organization_id, created_by, name, category, daily_wage_cents) values (${jose}, ${company.id}, 'user', 'José', 'Albañil', 48000)`);
  for (const project of [company.project, other]) await run(sql`insert into employee_projects (id, organization_id, created_by, employee_id, project_id) values (${randomUUID()}, ${company.id}, 'user', ${jose}, ${project})`);
  await as('admin');
});
afterAll(() => db.$client.end());

const run = async (query: ReturnType<typeof sql>) => (await company.run((tx) => tx.execute(query))).rows;
const as = async (role: Role, projects: string[] = []) => vi.mocked(currentIdentity).mockResolvedValue(await signIn(company, role, projects));
const answerOf = async (response: Promise<Response>) => { const answer = await response; return { status: answer.status, body: await answer.json() }; };
const save = async (date: string, overtime_hours: string, { project = company.project as string, day_fraction = '1' } = {}) => {
  const { status, body } = await answerOf(PUT(new Request('https://app.test/', { method: 'PUT', body: JSON.stringify({ project_id: project, date, entries: [{ employee_id: jose, day_fraction, overtime_hours }] }) })));
  expect(status, JSON.stringify(body.error)).toBe(200);
};
const read = async (query: Record<string, string>, project: string = company.project) => (await answerOf(GET(new Request(`https://app.test/?${new URLSearchParams({ project_id: project, ...query })}`)))).body.employees[0];
const week = (from: string, to: string, project?: string) => read({ from, to }, project);
const codes = ({ warnings = [] }: { warnings?: { code: string; date: string }[] }) => warnings.map(({ code, date }) => `${code} ${date}`);

test('hours over the limits are saved, and the list and the week say it', async () => {
  for (const [date, hours] of [['2027-01-04', '4.5'], ['2027-01-05', '4'], ['2027-01-06', '4']] as const) await save(date, hours);
  expect((await read({ date: '2027-01-04' })).warnings).toEqual([{ code: 'overtime_day', date: '2027-01-04' }, { code: 'work_day', date: '2027-01-04' }]);
  expect(await read({ date: '2027-01-05' })).not.toHaveProperty('warnings');
  await save('2027-01-07', '1');
  expect((await read({ date: '2027-01-07' })).warnings).toEqual([{ code: 'overtime_week', date: '2027-01-04', most: 13 }]);
  await save('2027-01-08', '0.5');
  expect(codes(await week('2027-01-04', '2027-01-10'))).toEqual(['overtime_day 2027-01-04', 'work_day 2027-01-04', 'overtime_days 2027-01-04', 'overtime_week 2027-01-04']);
  // The maximum is the one of its year.
  await run(sql`delete from attendance`);
  for (const date of ['2028-01-03', '2028-01-04', '2028-01-05']) await save(date, '4');
  await save('2028-01-06', '2');
  expect(codes(await week('2028-01-03', '2028-01-09'))).toEqual([]);
  await save('2028-01-07', '0.5');
  expect((await read({ date: '2028-01-07' })).warnings).toEqual([{ code: 'overtime_days', date: '2028-01-03' }, { code: 'overtime_week', date: '2028-01-03', most: 14 }]);
});

test('the projects of one day add up, and each one only warns about its own days', async () => {
  await save('2027-01-04', '3', { project: other, day_fraction: '0.5' });
  await save('2027-01-04', '2', { day_fraction: '0.5' });
  await save('2027-01-05', '6', { project: other });
  await save('2027-01-06', '0');
  await as('manager', [company.project]);
  expect(codes(await read({ date: '2027-01-04' }))).toEqual(['overtime_day 2027-01-04', 'work_day 2027-01-04']);
  const mine = await week('2027-01-04', '2027-01-10');
  expect(codes(mine)).toEqual(['overtime_day 2027-01-04', 'work_day 2027-01-04']);
  expect(JSON.stringify(mine)).not.toContain('Otra obra');
});

test('the hours of a full day are the ones of the company', async () => {
  await save('2027-01-09', '6');
  expect(codes(await read({ date: '2027-01-09' }))).toEqual(['overtime_day 2027-01-09']);
  await run(sql`update organizations set saturday_hours = 7, monday_hours = 7 where id = ${company.id}`);
  expect(codes(await read({ date: '2027-01-09' }))).toEqual(['overtime_day 2027-01-09', 'work_day 2027-01-09']);
});

test('before 2027 nothing is warned about, also in the week that crosses the year', async () => {
  await run(sql`insert into attendance (id, organization_id, created_by, employee_id, project_id, work_date, day_fraction, overtime_hours, daily_wage_cents) values (${randomUUID()}, ${company.id}, 'user', ${jose}, ${company.project}, '2026-12-31', 1, 12, 48000)`);
  await save('2027-01-01', '4');
  expect(codes(await week('2026-12-28', '2027-01-03'))).toEqual([]);
  expect(await read({ date: '2026-12-31' })).not.toHaveProperty('warnings');
});
