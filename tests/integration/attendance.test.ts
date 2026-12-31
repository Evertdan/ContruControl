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

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
let company: Awaited<ReturnType<typeof createCompany>>;
let [ana, luis] = ['', ''];
beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  vi.stubEnv('DATABASE_URL', url);
});
beforeEach(async () => {
  company = await createCompany(db);
  [ana, luis] = [await hire('Ana'), await hire('Luis', false)];
  await as('resident');
});
afterAll(() => db.$client.end());

const as = async (role: Role, projects = [company.project]) => vi.mocked(currentIdentity).mockResolvedValue(await signIn(company, role, projects));
const run = (query: ReturnType<typeof sql>) => company.run((tx) => tx.execute(query)).then(({ rows }) => rows);
const read = async (answer: Response) => ({ status: answer.status, body: await answer.json() });
const assign = (id: string, project = company.project) => run(sql`insert into employee_projects (id, organization_id, created_by, employee_id, project_id) values (${randomUUID()}, ${company.id}, 'user', ${id}, ${project})`);
async function hire(name: string, overtime = true) {
  const id = randomUUID();
  await run(sql`insert into employees (id, organization_id, created_by, name, category, daily_wage_cents, pays_overtime, overtime_rate_cents) values (${id}, ${company.id}, 'user', ${name}, 'Fierrero', 40000, ${overtime}, ${overtime ? 5000 : null})`);
  await assign(id);
  return id;
}
async function addProject() {
  const id = randomUUID();
  await run(sql`insert into projects (id, organization_id, created_by, client_id, name, location, contract_cents, tax_rate, start_date, execution_days)
    select ${id}, organization_id, 'user', client_id, 'Otra obra', 'Puebla', 100, 0.16, '2026-01-05', 30 from projects where id = ${company.project}`);
  await Promise.all([ana, luis].map((worker) => assign(worker, id)));
  return id;
}
const day = '2026-01-26';
const list = async (date = day, project = company.project) => (await read(await GET(new Request(`https://app.test/?${new URLSearchParams({ project_id: project, date })}`)))).body;
type Entry = { employee_id: string } & Record<string, unknown>;
const save = async (entries: Entry[], body: object = {}) => read(await PUT(new Request('https://app.test/', { method: 'PUT', body: JSON.stringify({ project_id: company.project, date: day, entries, ...body }) })));
const full = (employee_id: string, more: object = {}): Entry => ({ employee_id, day_fraction: '1', ...more });

test('a list is saved once, with the wage of that day and without showing it', async () => {
  const empty = await list();
  expect(empty).toEqual({ project_id: company.project, date: day, employees: ['Ana', 'Luis'].map((name, i) => ({ employee_id: [ana, luis][i], name, category: 'Fierrero', status: 'active', pays_overtime: i === 0, elsewhere: '0', saved: null })) });
  const entries = [full(ana, { overtime_hours: '1.50', entry_time: '07:00', exit_time: '17:00' }), full(luis, { day_fraction: '0' })];
  const first = await save(entries);
  expect(first.status).toBe(200);
  expect(first.body.employees[0].saved).toEqual({ id: expect.any(String), version: 1, is_paid: false, day_fraction: '1', entry_time: '07:00', exit_time: '17:00', overtime_hours: '1.5', budget_category_id: null, is_holiday: false });
  expect(JSON.stringify(first.body)).not.toMatch(/cents|wage|rate/);
  expect(await save(entries)).toEqual(first); // the phone lost the answer
  await run(sql`update employees set daily_wage_cents = 45000, overtime_rate_cents = 6000 where id = ${ana}`);
  expect(await run(sql`select day_fraction::float8 as day, daily_wage_cents::int as wage, overtime_rate_cents::int as rate, version from attendance order by day_fraction desc`)).toEqual([{ day: 1, wage: 40000, rate: 5000, version: 1 }, { day: 0, wage: 40000, rate: 0, version: 1 }]);
  expect((await run(sql`select summary from audit_log where action = 'attendance.write'`)).map(({ summary }) => summary).sort()).toEqual(['Pasó lista de Ana del 26 ene 2026: completo.', 'Pasó lista de Luis del 26 ene 2026: falta.']);
});

test('a worker has at most one day among all the projects, also when two lists arrive together', async () => {
  const other = await addProject();
  await as('manager', [company.project, other]);
  expect((await save([full(ana, { day_fraction: '0.5' })])).status).toBe(200);
  const over = await save([full(ana), full(luis)], { project_id: other });
  expect([over.status, over.body.error.code, over.body.error.fields]).toEqual([422, 'ATTENDANCE_EXCEEDS_DAY', { [ana]: 'Ana ya tiene medio día en otra obra.' }]);
  expect((await list(day, other)).employees.map(({ saved: one, elsewhere }: { saved: unknown; elsewhere: string }) => [one, elsewhere])).toEqual([[null, '0.5'], [null, '0']]); // nothing of that list
  expect((await save([full(ana, { day_fraction: '0.5' })], { project_id: other })).status).toBe(200);
  const next = { date: '2026-01-27' };
  const both = await Promise.all([save([full(ana), full(luis)], next), save([full(luis), full(ana)], { ...next, project_id: other })]);
  expect(both.map(({ status }) => status).sort()).toEqual([200, 422]);
  expect(await run(sql`select sum(day_fraction)::float8 as days from attendance where work_date = '2026-01-27' group by employee_id`)).toEqual([{ days: 1 }, { days: 1 }]);
});

test('two captures of the same day show both, and what they agree on is not a conflict', async () => {
  await save([full(ana), full(luis, { day_fraction: '0.5' })]);
  await run(sql`update team_members set name = 'María' where role = 'resident'`);
  await as('manager');
  expect((await save([full(ana), full(luis, { day_fraction: '0.5' })])).status).toBe(200);
  const clash = await save([full(ana), full(luis, { day_fraction: '0' })]);
  expect([clash.status, clash.body.error.code]).toEqual([409, 'VERSION_CONFLICT']);
  expect(clash.body.error.current.employees.map(({ saved: one }: { saved: { day_fraction: string } }) => one.day_fraction)).toEqual(['1', '0.5']);
  expect(clash.body.error.current.authors).toEqual({ [luis]: { name: 'María', at: expect.stringMatching(/^\d{4}-.*Z$/) } });
  const decided = await save([full(luis, { day_fraction: '0', version: 1 })], { reason: 'Comparé las dos listas' });
  expect(decided.body.employees[1].saved).toMatchObject({ day_fraction: '0', version: 2 });
  expect(await run(sql`select summary, changes -> 'day_fraction' as fraction from audit_log where action = 'attendance.write' order by created_at desc limit 1`)).toEqual([{ summary: 'Corrigió la asistencia de Luis del 26 ene 2026: falta. Motivo: Comparé las dos listas', fraction: { from: '0.5', to: '0' } }]);
  expect((await save([full(luis, { version: 1 })], { reason: 'Otra vez' })).status).toBe(409);
});

test('a past day is corrected with a reason, today without it, and a paid day never', async () => {
  await save([full(ana)]);
  const change = full(ana, { day_fraction: '0.5', version: 1 });
  expect((await save([change])).body.error.fields).toEqual({ reason: 'Escribe por qué corriges ese día.' });
  expect((await save([change], { reason: 'Salió antes' })).status).toBe(200);
  const today = { date: (await run(sql`select (now() at time zone timezone)::date::text as day from organizations`))[0]!.day };
  await save([full(ana)], today);
  expect((await save([change], today)).status).toBe(200);
  expect((await save([full(ana)], { date: '2999-01-01' })).body.error.fields).toEqual({ date: 'La fecha no puede ser futura.' });

  const [period, item] = [randomUUID(), randomUUID()];
  await run(sql`insert into payroll_periods (id, organization_id, created_by, starts_on, ends_on) values (${period}, ${company.id}, 'user', '2026-01-26', '2026-01-31')`);
  await run(sql`insert into payroll_items (id, organization_id, created_by, period_id, employee_id, full_days, half_days, overtime_hours, gross_cents, net_cents) values (${item}, ${company.id}, 'user', ${period}, ${ana}, 0, 1, 0, 20000, 20000)`);
  await run(sql`update attendance set payroll_item_id = ${item} where work_date = ${day}`);
  const { version } = (await list()).employees[0].saved;
  expect((await save([full(ana, { version })], { reason: 'Sí trabajó' })).body.error.code).toBe('ATTENDANCE_ALREADY_PAID');
  expect((await save([full(ana, { day_fraction: '0.5', version }), full(luis)])).status).toBe(200); // the same, and someone who was missing
});

test('overtime needs a worked day and a worker who is paid for it, and the budget line is of the project', async () => {
  const wrong = await save([full(ana, { day_fraction: '0', overtime_hours: '2' }), full(luis, { overtime_hours: '1' })]);
  expect([wrong.status, wrong.body.error.fields]).toEqual([422, { [ana]: 'Marcaste falta a Ana. Quita las horas extra.', [luis]: 'Luis no cobra horas extra. Deja 0.' }]);
  await save([full(luis), full(ana, { overtime_hours: '1' })]);
  await run(sql`update employees set pays_overtime = not pays_overtime, overtime_rate_cents = case when pays_overtime then null else 7000 end`);
  expect((await save([full(luis, { version: 1, overtime_hours: '2' }), full(ana, { version: 1, overtime_hours: '3' })], { reason: 'Faltaban horas' })).status).toBe(200);
  expect(await run(sql`select overtime_hours::float8 as hours, overtime_rate_cents::int as rate from attendance order by hours`)).toEqual([{ hours: 2, rate: 7000 }, { hours: 3, rate: 5000 }]);
  const line = randomUUID();
  await run(sql`insert into budget_categories (id, organization_id, created_by, project_id, name) values (${line}, ${company.id}, 'user', ${company.project}, 'Muros')`);
  const next = { date: '2026-01-27' };
  expect((await save([full(ana, { budget_category_id: line })], next)).body.employees[0].saved.budget_category_id).toBe(line);
  expect((await save([full(luis, { budget_category_id: randomUUID() })], next)).body.error.fields).toEqual({ budget_category_id: 'Elige una partida de esta obra.' });
  for (const entry of [full(luis, { overtime_hours: '17' }), full(luis, { day_fraction: '2' }), full(luis, { entry_time: '25:00' }), full(luis, { daily_wage_cents: 1 })]) expect((await save([entry], next)).status).toBe(422);
  expect((await save([full(luis), full(luis)], next)).status).toBe(422);
});

test('the list has who worked there that day', async () => {
  const names = async (date = day) => (await list(date)).employees.map(({ name }: { name: string }) => name);
  await run(sql`update employee_projects set removed_at = '2026-01-26T18:00:00Z' where employee_id = ${luis}`);
  expect([await names(), await names('2026-01-27')]).toEqual([['Ana', 'Luis'], ['Ana']]);
  expect((await save([full(luis)], { date: '2026-01-27' })).body.error.fields).toEqual({ [luis]: 'Esta persona no trabajaba en la obra ese día.' });
  await run(sql`update employees set status = 'terminated', terminated_on = '2026-01-26' where id = ${ana}`);
  expect([await names(), await names('2026-01-27')]).toEqual([['Ana', 'Luis'], []]);
});

test('each role takes the list of their projects, and a stopped project only until that day', async () => {
  await as('accountant', []);
  expect([(await list()).employees.length, (await save([full(ana)])).status]).toEqual([2, 403]);
  await as('resident', []);
  expect([(await list()).error.code, (await save([full(ana)])).status]).toEqual(['NOT_FOUND', 404]);
  await as('resident');
  await run(sql`update projects set status = 'suspended', status_changed_at = '2026-01-26T18:00:00Z', status_reason = 'Lluvia' where id = ${company.project}`);
  expect((await save([full(ana)])).status).toBe(200);
  expect((await save([full(ana)], { date: '2026-01-27' })).body.error.code).toBe('INVALID_TRANSITION');
  company = await createCompany(db);
  await as('admin');
  expect((await save([full(ana)])).status).toBe(422); // of another company
});
