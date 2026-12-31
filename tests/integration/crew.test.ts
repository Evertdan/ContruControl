import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { POST } from '@/app/api/employees/route';
import { GET, PUT } from '@/app/api/projects/[id]/employees/route';
import { cancelPeriod, closePeriod } from '@/core/people/application/payroll';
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
beforeEach(async () => {
  company = await createCompany(db);
  await as('manager');
});
afterAll(() => db.$client.end());

const as = async (role: Role, projects = [company.project]) => vi.mocked(currentIdentity).mockResolvedValue(await signIn(company, role, projects));
const run = (query: ReturnType<typeof sql>) => company.run((tx) => tx.execute(query)).then(({ rows }) => rows);
const answer = async (made: Response) => ({ status: made.status, body: await made.json() });
const on = () => ({ params: Promise.resolve({ id: company.project }) });
const create = async (name: string, body: object = {}) => answer(await POST(new Request('https://app.test/', { method: 'POST', body: JSON.stringify({ id: randomUUID(), name, category: 'Fierrero', daily_wage_cents: 400_00, ...body }) })));
const read = async () => answer(await GET(new Request('https://app.test/'), on()));
const put = async (version: number, employees: string[]) => answer(await PUT(new Request('https://app.test/', { method: 'PUT', body: JSON.stringify({ version, employees }) }), on()));
const names = (people: { name: string }[]) => people.map(({ name }) => name);
const since = async () => (await run(sql`select created_at::date::text as day, removed_at is null as here from employee_projects order by created_at`));

test('workers come and go, and the days that they worked stay', async () => {
  const [ana, luis] = [(await create('Ana')).body.id, (await create('Luis')).body.id];
  await run(sql`insert into attendance (id, organization_id, created_by, employee_id, project_id, work_date, day_fraction, daily_wage_cents) values (${randomUUID()}, ${company.id}, 'user', ${ana}, ${company.project}, '2026-01-13', 0.5, 40000)`);
  const both = await put(1, [ana, luis, luis]);
  expect([both.status, both.body.version, names(both.body.employees), both.body.available]).toEqual([200, 2, ['Ana', 'Luis'], []]);
  expect(both.body.employees[0]).toEqual({ id: ana, name: 'Ana', kind: 'site', category: 'Fierrero', status: 'active', daily_wage_cents: 400_00, days: 0.5, paid_cents: 0 });
  expect(await put(2, [luis, ana])).toEqual(both); // the same people, nothing changes
  expect((await put(1, [ana])).body.error).toMatchObject({ code: 'VERSION_CONFLICT', current: { version: 2 } });
  const left = (await put(2, [luis])).body;
  expect([names(left.employees), names(left.available), left.available[0].days]).toEqual([['Luis'], ['Ana'], 0.5]);
  expect((await run(sql`select summary from audit_log where action = 'worker.write' order by created_at offset 2`)).map(({ summary }) => summary).sort()).toEqual([
    'Asignó a Ana a la obra Casa de prueba.', 'Asignó a Luis a la obra Casa de prueba.', 'Retiró a Ana de la obra Casa de prueba.',
  ]);
});

test('whoever comes back starts again today', async () => {
  const { id } = (await create('Ana', { project_ids: [company.project] })).body;
  await run(sql`update employee_projects set created_at = '2026-01-05'`);
  expect((await put(2, [id])).status).toBe(200);
  expect(await since()).toEqual([{ day: '2026-01-05', here: true }]);
  await put(2, []);
  expect(await since()).toEqual([{ day: '2026-01-05', here: false }]);
  await put(3, [id]);
  // The stay before is kept, with the days that nobody listed.
  expect(await since()).toEqual([{ day: '2026-01-05', here: false }, { day: (await run(sql`select current_date::text as day`))[0]!.day, here: true }]);
});

test('a worker can be registered in their projects at once, only in those that the person manages', async () => {
  const made = await create('Ana', { project_ids: [company.project, company.project] });
  expect([made.status, made.body.projects]).toEqual([201, [{ id: company.project, name: 'Casa de prueba' }]]);
  expect(names((await read()).body.employees)).toEqual(['Ana']);
  const { id } = made.body;
  expect((await create('Ana', { id, project_ids: [company.project] })).status).toBe(200);
  await run(sql`update employee_projects set removed_at = now()`);
  expect((await create('Ana', { id, project_ids: [company.project] })).body.error.code).toBe('IDEMPOTENCY_CONFLICT');
  expect((await create('Luis', { project_ids: [randomUUID()] })).status).toBe(404);
  expect(await run(sql`select name from employees`)).toEqual([{ name: 'Ana' }]);
});

test('a resident sees who works there without wages, and a terminated or foreign worker is refused', async () => {
  const { id } = (await create('Ana', { project_ids: [company.project] })).body;
  await as('resident');
  const seen = await read();
  expect(Object.keys(seen.body)).toEqual(['version', 'employees']);
  expect(seen.body.employees[0]).not.toHaveProperty('daily_wage_cents');
  expect((await put(2, [])).status).toBe(403);
  await as('manager', []);
  expect([(await read()).status, (await put(2, [])).status]).toEqual([404, 404]);
  await as('admin');
  expect((await put(2, [randomUUID()])).body.error.fields).toEqual({ employees: 'Uno de los trabajadores ya no está activo.' });
  await run(sql`update employees set status = 'terminated', terminated_on = '2026-01-20' where id = ${id}`);
  expect((await put(2, [id])).status).toBe(422);
});

test('each worker shows what was paid for their work here, only to who sees wages and payroll', async () => {
  const other = randomUUID();
  await run(sql`insert into projects (id, organization_id, created_by, client_id, name, location, contract_cents, tax_rate, start_date, execution_days) select ${other}, organization_id, 'user', client_id, 'Nave', 'Puebla', 100, 0.16, start_date, 30 from projects`);
  const ana = (await create('Ana', { project_ids: [company.project] })).body.id;
  await create('Luis', { project_ids: [company.project] });
  await create('Iván');
  await run(sql`insert into salary_advances (id, organization_id, created_by, employee_id, amount_cents, given_on) values (${randomUUID()}, ${company.id}, 'user', ${ana}, 10000, '2026-01-12')`);
  const admin = { ...(await signIn(company, 'admin')), role: 'admin' as const, projectIds: [], memberId: '' };
  // A period of the whole company with these days of Ana, closed for real so the projects are charged.
  const closed = async (days: [string, string, number][], net_cents: number) => {
    const id = randomUUID();
    for (const [date, project, fraction] of days) await run(sql`insert into attendance (id, organization_id, created_by, employee_id, project_id, work_date, day_fraction, daily_wage_cents) values (${randomUUID()}, ${company.id}, 'user', ${ana}, ${project}, ${date}, ${fraction}, 40000)`);
    await run(sql`insert into payroll_periods (id, organization_id, created_by, starts_on, ends_on) values (${id}, ${company.id}, 'user', ${days[0]![0]}, ${days.at(-1)![0]})`);
    const { version } = await closePeriod(admin, id, { version: 1, net_cents, deductions: [] }, db);
    return { id, version };
  };
  const pay = (period: string) => run(sql`update payroll_items set signed_at = now(), paid_at = now() where period_id = ${period}`);
  const paid = async () => (await read()).body.employees.map((one: { paid_cents?: number }) => one.paid_cents);

  // Half a day here and a whole one elsewhere, less the advance that she already had.
  const both = await closed([['2026-01-13', company.project, 0.5], ['2026-01-14', other, 1]], 500_00);
  expect(await paid()).toEqual([0, 0]); // closed, and nobody paid it yet
  await pay(both.id);
  expect(await paid()).toEqual([200_00, 0]);
  await closed([['2026-01-15', company.project, 1]], 400_00); // closed and unpaid
  const reopened = await closed([['2026-01-16', company.project, 1]], 400_00);
  await cancelPeriod(admin, reopened.id, { version: reopened.version }, db);
  expect(await paid()).toEqual([200_00, 0]);
  expect((await read()).body.available[0]).not.toHaveProperty('paid_cents');

  await as('accountant');
  expect(await paid()).toEqual([200_00, 0]);
  await run(sql`insert into employee_projects (id, organization_id, created_by, employee_id, project_id) values (${randomUUID()}, ${company.id}, 'user', ${ana}, ${other})`);
  await as('manager', [other]);
  const there = await answer(await GET(new Request('https://app.test/'), { params: Promise.resolve({ id: other }) }));
  expect(there.body.employees.map((one: { paid_cents: number }) => one.paid_cents)).toEqual([400_00]);
  await as('resident');
  for (const one of (await read()).body.employees) expect(one).not.toHaveProperty('paid_cents');
});
