import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { GET } from '@/app/api/attendance/route';
import { changeEmployeeStatus } from '@/core/people/application/employees';
import type { Role } from '@/core/shared/permissions';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { assignEmployees } from '@/db/employees';
import { currentIdentity } from '@/lib/server/session';
import { createCompany, signIn } from './fixtures';

vi.mock('@/lib/server/session', () => ({ currentIdentity: vi.fn(async () => null) }));

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
let company: Awaited<ReturnType<typeof createCompany>>;
let [other, ana, luis] = ['', '', ''];
beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  vi.stubEnv('DATABASE_URL', url);
});
beforeEach(async () => {
  company = await createCompany(db);
  [other, ana, luis] = [randomUUID(), await hire('Ana'), await hire('Luis')];
  await run(sql`insert into projects (id, organization_id, created_by, client_id, name, location, contract_cents, tax_rate, start_date, execution_days)
    select ${other}, organization_id, 'user', client_id, 'Otra obra', 'Puebla', 100, 0.16, '2026-01-05', 30 from projects where id = ${company.project}`);
  await as('resident');
});
afterAll(() => db.$client.end());

const as = async (role: Role, projects: string[] = [company.project]) => vi.mocked(currentIdentity).mockResolvedValue(await signIn(company, role, projects));
const run = (query: ReturnType<typeof sql>) => company.run((tx) => tx.execute(query));
async function hire(name: string) {
  const id = randomUUID();
  await run(sql`insert into employees (id, organization_id, created_by, name, category, daily_wage_cents) values (${id}, ${company.id}, 'user', ${name}, 'Fierrero', 43210)`);
  await run(sql`insert into employee_projects (id, organization_id, created_by, employee_id, project_id, created_at) values (${randomUUID()}, ${company.id}, 'user', ${id}, ${company.project}, '2026-01-20T15:00:00Z')`);
  return id;
}
const attend = (id: string, date: string, fraction: number, overtime = 0, project: string = company.project) =>
  run(sql`insert into attendance (id, organization_id, created_by, employee_id, project_id, work_date, day_fraction, overtime_hours, daily_wage_cents) values (${randomUUID()}, ${company.id}, 'user', ${id}, ${project}, ${date}, ${fraction}, ${overtime}, 43210)`);
const read = async (query: Record<string, string>) => {
  const answer = await GET(new Request(`https://app.test/?${new URLSearchParams({ from: '2026-01-19', to: '2026-01-25', ...query })}`));
  return { status: answer.status, body: await answer.json() };
};
const missing = async () => Object.fromEntries((await read({ project_id: company.project })).body.employees.map((one: { name: string; missing: string[] }) => [one.name, one.missing.map((day) => Number(day.slice(8)))]));

test('the week shows each day and who is missing from every list', async () => {
  await attend(ana, '2026-01-20', 1, 1.5);
  await attend(ana, '2026-01-21', 0);
  await attend(ana, '2026-01-22', 1, 0, other);
  const { body } = await read({ project_id: company.project });
  expect(body.days).toHaveLength(7);
  expect(body.employees[0]).toEqual({ employee_id: ana, name: 'Ana', category: 'Fierrero', missing: ['2026-01-23', '2026-01-24'], days: [
    { date: '2026-01-21', id: expect.any(String), version: 1, day_fraction: '0', overtime_hours: '0', is_paid: false, is_holiday: false }, { date: '2026-01-20', id: expect.any(String), version: 1, day_fraction: '1', overtime_hours: '1.5', is_paid: false, is_holiday: false },
  ] });
  // Not before being assigned, nor on Sunday.
  expect((await missing()).Luis).toEqual([20, 21, 22, 23, 24]);
  expect(JSON.stringify(body)).not.toMatch(/43210|wage|rate/);
});

test('nobody is missing after leaving, or while the project is stopped, or in the future', async () => {
  await run(sql`update employee_projects set removed_at = '2026-01-22T18:00:00Z' where employee_id = ${ana}`);
  await run(sql`update employees set status = 'terminated', terminated_on = '2026-01-21' where id = ${luis}`);
  await attend(ana, '2026-01-20', 1);
  await attend(luis, '2026-01-20', 1);
  expect(await missing()).toEqual({ Ana: [21, 22], Luis: [21] });
  // The same when nobody ever put them in a list.
  await run(sql`delete from attendance`);
  expect(await missing()).toEqual({ Ana: [20, 21, 22], Luis: [20, 21] });
  await attend(ana, '2026-01-20', 1);
  await attend(luis, '2026-01-20', 1);
  await run(sql`update projects set status = 'suspended', status_changed_at = '2026-01-21T18:00:00Z', status_reason = 'Lluvia' where id = ${company.project}`);
  expect(await missing()).toEqual({ Ana: [21], Luis: [21] });
  const next = await read({ project_id: company.project, from: '2999-01-01', to: '2999-01-07' });
  expect(next.body.employees).toEqual([]);
});

test('whoever leaves and comes back still owes the days before, and none of the ones in between', async () => {
  const change = (body: object) => changeEmployeeStatus({ userId: 'admin-1', organizationId: company.id, memberId: randomUUID(), role: 'admin', projectIds: [] }, ana, body, db);
  const stay = () => run(sql`select removed_at is not null as ended from employee_projects where employee_id = ${ana} order by created_at`);
  await change({ status: 'terminated', last_day: '2026-01-21' });
  expect((await missing()).Ana).toEqual([20, 21]);
  await change({ status: 'terminated', last_day: '2026-01-22' });
  expect((await missing()).Ana).toEqual([20, 21, 22]);
  // Taken off the project after the real last day.
  await run(sql`update employee_projects set removed_at = '2026-01-24T18:00:00Z' where employee_id = ${ana}`);
  await change({ status: 'terminated', last_day: '2026-01-21' });
  await change({ status: 'terminated', last_day: '2026-01-22' });
  await change({ status: 'active' });
  expect((await stay()).rows).toEqual([{ ended: true }]);
  expect((await missing()).Ana).toEqual([20, 21, 22]);
  await company.run((tx) => assignEmployees(tx, { organizationId: company.id, userId: 'user', projectId: company.project }, [ana, ana.toUpperCase()]));
  expect((await stay()).rows).toEqual([{ ended: true }, { ended: false }]);
  expect((await missing()).Ana).toEqual([20, 21, 22]);
});

test('the days of a worker have their totals, only from the projects that the person sees', async () => {
  await attend(ana, '2026-01-20', 1, 0.1);
  await attend(ana, '2026-01-21', 0.5, 0.2);
  await attend(ana, '2026-01-22', 0);
  await attend(ana, '2026-01-21', 0.5, 0, other);
  const { body } = await read({ employee_id: ana });
  expect(body).toMatchObject({ name: 'Ana', work_hours: '8', totals: { full_days: 1, half_days: 1, absences: 1, overtime_hours: '0.3' } });
  expect(body.days.map(({ date, project_name }: { date: string; project_name: string }) => [date, project_name])).toEqual([['2026-01-22', 'Casa de prueba'], ['2026-01-21', 'Casa de prueba'], ['2026-01-20', 'Casa de prueba']]);
  await as('accountant', []);
  expect((await read({ employee_id: ana })).body.totals.half_days).toBe(2);
  await as('resident', [other]);
  expect([(await read({ employee_id: ana })).status, (await read({ project_id: company.project })).status]).toEqual([404, 404]);
});

test('a period has up to 31 days', async () => {
  const wrong: Record<string, string>[] = [{ to: '2026-01-18' }, { to: '2026-02-19' }, { from: 'ayer' }, { from: '0000-01-01', to: '0000-01-07' }];
  for (const one of wrong) expect((await read({ project_id: company.project, ...one })).status).toBe(422);
  expect((await read({ project_id: company.project, to: '2026-02-18' })).status).toBe(200);
});
