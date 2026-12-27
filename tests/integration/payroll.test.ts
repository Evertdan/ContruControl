import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { GET as READ, PATCH } from '@/app/api/payroll-periods/[id]/route';
import { GET, POST } from '@/app/api/payroll-periods/route';
import { GET as ADVANCES } from '@/app/api/salary-advances/route';
import type { Role } from '@/core/shared/permissions';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { currentIdentity } from '@/lib/server/session';
import { createCompany, signIn } from './fixtures';

vi.mock('@/lib/server/session', () => ({ currentIdentity: vi.fn(async () => null) }));

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
let company: Awaited<ReturnType<typeof createCompany>>;
let [jose, miguel, other] = ['', '', ''];
beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  vi.stubEnv('DATABASE_URL', url);
});
beforeEach(async () => {
  company = await createCompany(db);
  [jose, miguel, other] = [randomUUID(), randomUUID(), randomUUID()];
  await run(sql`insert into projects (id, organization_id, created_by, client_id, name, location, contract_cents, tax_rate, start_date, execution_days) select ${other}, organization_id, 'user', client_id, 'Otra obra', 'Puebla', 100, 0.16, '2026-01-05', 30 from projects where id = ${company.project}`);
  for (const [id, name, wage] of [[jose, 'José', 40_000], [miguel, 'Miguel', 35_000]]) {
    await run(sql`insert into employees (id, organization_id, created_by, name, kind, category, daily_wage_cents) values (${id}, ${company.id}, 'user', ${name}, 'site', 'Albañil', ${wage})`);
    await run(sql`insert into employee_projects (id, organization_id, created_by, employee_id, project_id, created_at) values (${randomUUID()}, ${company.id}, 'user', ${id}, ${company.project}, '2026-01-05T18:00:00Z')`);
  }
  await as('accountant');
});
afterAll(() => db.$client.end());

const as = async (role: Role, projects: string[] = []) => vi.mocked(currentIdentity).mockResolvedValue(await signIn(company, role, projects));
const run = async (query: ReturnType<typeof sql>) => (await company.run((tx) => tx.execute(query))).rows;
const answerOf = async (response: Promise<Response>) => { const answer = await response; return { status: answer.status, body: await answer.json() }; };
const send = (body: unknown, method = 'POST') => new Request('https://app.test/', { method, body: JSON.stringify(body) });
const at = (id: string) => ({ params: Promise.resolve({ id }) });
const search = (query: Record<string, string>) => new Request(`https://app.test/?${new URLSearchParams(query)}`);
const open = (more = {}) => answerOf(POST(send({ id: randomUUID(), project_id: company.project, starts_on: '2026-01-13', ends_on: '2026-01-27', ...more })));
const read = (id: string) => answerOf(READ(new Request('https://app.test/'), at(id)));
type Day = { project?: string; fraction?: string; wage?: number; overtime?: string };
const work = (employee: string, day: string, { project = company.project, fraction = '1', wage = employee === jose ? 40_000 : 35_000, overtime = '0' }: Day = {}) =>
  run(sql`insert into attendance (id, organization_id, created_by, employee_id, project_id, work_date, day_fraction, daily_wage_cents, overtime_hours, overtime_rate_cents) values (${randomUUID()}, ${company.id}, 'user', ${employee}, ${project}, ${day}, ${fraction}::numeric, ${wage}, ${overtime}::numeric, 5000)`);
/** From Tuesday 13 to Tuesday 27 there are 13 working days. */
const workDays = [13, 14, 15, 16, 17, 19, 20, 21, 22, 23, 24, 26, 27].map((day) => `2026-01-${day}`);

test('José is paid $5,300 and Miguel $4,025, with the wage of each day', async () => {
  for (const [i, day] of workDays.entries()) {
    await work(jose, day, { fraction: i === 12 ? '0.5' : '1', overtime: i < 3 ? '2' : '0' });
    if (i < 13) await work(miguel, day, { fraction: i >= 10 ? '0.5' : '1' });
  }
  await run(sql`insert into salary_advances (id, organization_id, created_by, employee_id, amount_cents, given_on) values (${randomUUID()}, ${company.id}, 'user', ${miguel}, 500000, '2026-01-20')`);
  // A raise today does not change the days already worked.
  await run(sql`update employees set daily_wage_cents = 90000 where id = ${jose}`);
  const { status, body } = await open();
  expect(status).toBe(201);
  expect(body).toMatchObject({ status: 'draft', project_name: 'Casa de prueba', starts_on: '2026-01-13', ends_on: '2026-01-27', net_cents: 530_000 });
  expect(body.employees).toMatchObject([
    { employee_id: jose, name: 'José', category: 'Albañil', missing_days: [], pay: { full_days: 12, half_days: 1, overtime_hours: '6', gross_cents: 530_000, deductions_cents: 0, net_cents: 530_000, pending_advances_cents: 0 } },
    { employee_id: miguel, name: 'Miguel', category: 'Albañil', missing_days: [], pay: { full_days: 10, half_days: 3, overtime_hours: '0', gross_cents: 402_500, deductions_cents: 402_500, net_cents: 0, pending_advances_cents: 97_500 } },
  ]);
});

test('a period is of one project or of all, and only has its own days that nobody paid', async () => {
  await work(jose, '2026-01-12');
  await work(jose, '2026-01-13', { fraction: '0.5' });
  await work(jose, '2026-01-13', { project: other, fraction: '0.5' });
  await work(jose, '2026-01-14');
  const dates = { starts_on: '2026-01-13', ends_on: '2026-01-14' };
  const { body: one } = await open(dates);
  expect(one.employees[0].pay).toMatchObject({ full_days: 1, half_days: 1, gross_cents: 60_000 });
  // Miguel is in no list: his days are not calculated, they are asked for.
  expect(one.employees[1]).toMatchObject({ name: 'Miguel', missing_days: ['2026-01-13', '2026-01-14'], pay: null });
  const { body: all } = await open({ ...dates, project_id: null });
  expect(all).toMatchObject({ project_id: null, project_name: null, net_cents: 80_000 });

  const item = randomUUID();
  await run(sql`insert into payroll_items (id, organization_id, created_by, period_id, employee_id, full_days, half_days, overtime_hours, gross_cents, net_cents) values (${item}, ${company.id}, 'user', ${one.id}, ${jose}, 1, 1, 0, 60000, 60000)`);
  await run(sql`update attendance set payroll_item_id = ${item} where project_id = ${company.project} and work_date >= '2026-01-13'`);
  expect((await read(all.id)).body.net_cents).toBe(20_000);
  const { body: advances } = await answerOf(ADVANCES(search({ employee_id: jose })));
  expect([advances.pending_cents, advances.earned_cents]).toEqual([0, 60_000]);
});

test('a draft changes its dates, and refuses the ones that cannot be', async () => {
  const id = randomUUID();
  const { body } = await open({ id });
  expect((await open({ id })).status).toBe(200);
  expect((await open({ id, ends_on: '2026-01-20' })).status).toBe(409);
  expect((await open({ starts_on: '2026-01-28' })).body.error.fields).toHaveProperty('ends_on');
  expect((await open({ ends_on: '2026-02-13' })).body.error.fields).toHaveProperty('ends_on');
  expect((await open({ project_id: randomUUID() })).status).toBe(404);
  const change = (more = {}) => answerOf(PATCH(send({ version: 1, project_id: null, starts_on: '2026-01-19', ends_on: '2026-01-24', ...more }, 'PATCH'), at(body.id)));
  expect((await change()).body).toMatchObject({ version: 2, project_id: null, starts_on: '2026-01-19' });
  expect((await change({ ends_on: '2026-01-23' })).body.error.code).toBe('VERSION_CONFLICT');
  await run(sql`update payroll_periods set status = 'cancelled' where id = ${id}`);
  expect((await change({ version: 3 })).body.error.code).toBe('INVALID_TRANSITION');
});

test('a manager reads the periods of their projects, and only who keeps the books opens them', async () => {
  const [mine, theirs, all] = [(await open()).body.id, (await open({ project_id: other })).body.id, (await open({ project_id: null, ends_on: '2026-01-28' })).body.id];
  const page = (await answerOf(GET(search({ limit: '1' })))).body;
  expect(page.data[0]).toMatchObject({ id: all, people: null, net_cents: null });
  expect((await answerOf(GET(search({ cursor: page.next_cursor, project_id: other })))).body.data.map(({ id }: { id: string }) => id)).toEqual([theirs]);
  for (const project of [company.project, other]) await work(miguel, '2026-01-13', { project, fraction: '0.5' });
  await as('manager', [company.project]);
  // Not what he earned where this manager does not work.
  expect((await answerOf(ADVANCES(search({ employee_id: miguel })))).body.earned_cents).toBe(17_500);
  expect((await answerOf(GET(search({})))).body.data.map(({ id }: { id: string }) => id)).toEqual([mine]);
  expect([(await read(mine)).status, (await read(theirs)).status, (await read(all)).status, (await open()).status]).toEqual([200, 404, 404, 403]);
  await as('resident', [company.project]);
  expect([(await read(mine)).status, (await answerOf(GET(search({})))).status]).toEqual([403, 403]);
});
