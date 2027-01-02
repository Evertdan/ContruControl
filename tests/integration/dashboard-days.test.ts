import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { GET as READ_LIST } from '@/app/api/attendance/route';
import { GET } from '@/app/api/dashboard/route';
import type { Role } from '@/core/shared/permissions';
import { applyMigrations } from '@/db/apply-migrations';
import type { ListedWorker } from '@/db/attendance';
import { createDatabase } from '@/db/client';
import { currentIdentity } from '@/lib/server/session';
import { createCompany, signIn } from './fixtures';

/** Holidays start in 2027, and the limits of a day are easier to see in a fixed one. */
const today = '2027-12-31';
vi.mock('@/lib/server/session', () => ({ currentIdentity: vi.fn(async () => null) }));
vi.mock('@/db/transactions', async (original) => ({ ...(await original<typeof import('@/db/transactions')>()), companyDays: async () => ({ today: '2027-12-31', stopped: null }) }));

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
let company: Awaited<ReturnType<typeof createCompany>>;
beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  vi.stubEnv('DATABASE_URL', url);
});
beforeEach(async () => { company = await createCompany(db); });
afterAll(() => db.$client.end());

const as = async (role: Role, projects: string[]) => vi.mocked(currentIdentity).mockResolvedValue(await signIn(company, role, projects));
const add = async (table: string, fields: Record<string, unknown>) => {
  const row = { id: randomUUID(), organization_id: company.id, created_by: 'user', ...fields };
  await company.run((tx) => tx.execute(sql`insert into ${sql.identifier(table)} (${sql.join(Object.keys(row).map((name) => sql.identifier(name)), sql`, `)}) values (${sql.join(Object.values(row).map((value) => sql`${value}`), sql`, `)})`));
  return row.id;
};
const project = async (name: string, more = {}) => {
  const { rows } = await company.run((tx) => tx.execute<{ id: string }>(sql`select id from clients`));
  return add('projects', { client_id: rows[0]!.id, name, location: 'Puebla', contract_cents: 100, tax_rate: 0.16, start_date: '2026-01-05', execution_days: 30, ...more });
};
const worker = (name: string, more = {}) => add('employees', { name, category: 'Albañil', daily_wage_cents: 400_00, ...more });
const stay = (employee_id: string, project_id: string, removed_at: string | null = null) => add('employee_projects', { employee_id, project_id, removed_at });
const hire = async (name: string, project_id: string, more = {}) => { const id = await worker(name, more); await stay(id, project_id); return id; };
const mark = (employee_id: string, project_id: string, day_fraction: string, more = {}) => add('attendance', { employee_id, project_id, work_date: today, day_fraction, daily_wage_cents: 400_00, ...more });
const ask = async (query = '') => (await GET(new Request(`https://app.test/?${query}`))).json();
/** The same day, as the list of that project says it. */
const fromList = async (project_id: string) => {
  const { employees } = (await (await READ_LIST(new Request(`https://app.test/?project_id=${project_id}&date=${today}`))).json()) as { employees: ListedWorker[] };
  const saved = employees.flatMap((one) => (one.saved ? [{ ...one.saved, name: one.name }] : []));
  const off = saved.filter((one) => one.day_fraction === '0');
  const resting = off.filter((one) => one.is_holiday).length;
  return { expected: employees.length, present: saved.length - off.length, absent: saved.length > 0 ? off.filter((one) => !one.is_holiday).map((one) => one.name) : null, ...(resting > 0 && { on_holiday: resting }) };
};

test('the day of each project is the one of its list, whoever moved, left, rested or was already paid', async () => {
  const [house, empty, moved, rested, stopped, foreign] = [company.project, await project('almacén'), await project('Bodega'), await project('Nave'), await project('Detenida', { status: 'suspended', status_reason: 'Lluvia' }), await project('Ajena')];
  // The house: a full day that was already paid, half a day, two absences, a holiday and one without a mark.
  const [jose, half] = [await hire('José', house), await hire('Luis', house)];
  const period_id = await add('payroll_periods', { project_id: house, starts_on: today, ends_on: today, status: 'closed' });
  const payroll_item_id = await add('payroll_items', { period_id, employee_id: jose, full_days: 1, half_days: 0, overtime_hours: 0, gross_cents: 400_00, net_cents: 400_00 });
  await mark(jose, house, '1', { payroll_item_id });
  await mark(half, house, '0.5');
  for (const name of ['Tomás', 'ana']) await mark(await hire(name, house), house, '0');
  await mark(await hire('Rosa', house), house, '0', { is_holiday: true });
  await hire('Sin marca', house);
  // Who left the company or the project before that day is not expected, unless the list has them.
  await hire('Baja ayer', house, { status: 'terminated', terminated_on: '2027-12-30' });
  await hire('Baja hoy', house, { status: 'terminated', terminated_on: today });
  const gone = await worker('Zoe');
  await stay(gone, house, '2027-12-01T12:00:00Z');
  await mark(gone, house, '0');
  // The warehouse, without a list: the other half of Luis, who came back to it. The day ends at midnight of the company.
  await stay(half, moved, '2027-11-01T12:00:00Z');
  await stay(half, moved);
  await stay(jose, moved, '2027-12-31T05:59:00Z');
  await stay(await worker('Salió hoy'), moved, '2027-12-31T06:01:00Z');
  await mark(await hire('Eva', rested), rested, '0', { is_holiday: true });
  await mark(await hire('Ivo', stopped), stopped, '1');
  await mark(await hire('Uma', foreign), foreign, '1');
  const log = await add('daily_logs', { project_id: moved, log_date: today, weather: 'sunny' });

  const days = [
    { id: empty, name: 'almacén', expected: 0, present: 0, absent: null, log: null },
    { id: moved, name: 'Bodega', expected: 2, present: 0, absent: null, log: { id: log, status: 'draft' } },
    { id: house, name: 'Casa de prueba', expected: 8, present: 2, absent: ['ana', 'Tomás', 'Zoe'], on_holiday: 1, log: null },
    { id: rested, name: 'Nave', expected: 1, present: 0, absent: [], on_holiday: 1, log: null },
  ];
  const mine = [house, empty, moved, rested, stopped];
  await as('resident', mine);
  expect((await ask()).day.projects).toEqual(days);
  for (const { id, name, log, ...day } of days) expect(day, name).toEqual(await fromList(id));
  expect((await ask(`project_id=${house}`)).day.projects).toEqual([days[2]]);

  // Another list of Luis in the same day counts in its own project only.
  await mark(half, moved, '0.5');
  expect((await ask()).day.projects).toEqual(days.map((one) => (one.id === moved ? { ...one, present: 1, absent: [] } : one)));
  await as('resident', []);
  expect((await ask()).day).toEqual({ projects: [], expenses: [] });
  for (const role of ['admin', 'manager', 'accountant'] as const) { await as(role, mine); expect((await ask()).day, role).toBeNull(); }
});

test('the day of five projects takes as many queries as the one of a single project', async () => {
  const projects = [company.project];
  for (const name of ['Uno', 'Dos', 'Tres', 'Cuatro']) projects.push(await project(name));
  for (const id of projects) await mark(await hire('José', id), id, '1');
  const query = vi.spyOn(pg.Client.prototype, 'query');
  const count = async (mine: string[]) => {
    await as('resident', mine);
    await ask();
    query.mockClear();
    expect((await ask()).day.projects).toHaveLength(mine.length);
    return query.mock.calls.length;
  };
  try {
    const withOne = await count(projects.slice(0, 1));
    expect(withOne).toBeGreaterThan(5);
    expect(await count(projects)).toBe(withOne);
  } finally {
    query.mockRestore();
  }
});
