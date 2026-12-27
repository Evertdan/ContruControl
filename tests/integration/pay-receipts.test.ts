import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { POST as PAY } from '@/app/api/payroll-items/[id]/pay/route';
import { GET as READ } from '@/app/api/payroll-items/[id]/route';
import { POST as SIGN } from '@/app/api/payroll-items/[id]/sign/route';
import { POST as CANCEL } from '@/app/api/payroll-periods/[id]/cancel/route';
import { POST as CLOSE } from '@/app/api/payroll-periods/[id]/close/route';
import { GET as PERIOD } from '@/app/api/payroll-periods/[id]/route';
import { POST } from '@/app/api/payroll-periods/route';
import { POST as SPEND } from '@/app/api/transactions/route';
import { POST as CANCEL_MOVEMENT } from '@/app/api/transactions/[id]/cancel/route';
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
  await work(jose, '2026-01-13', { overtime: '1.5' });
  await work(jose, '2026-01-14', { fraction: '0.5' });
  for (const day of ['2026-01-13', '2026-01-14']) await work(miguel, day);
  await as('accountant');
});
afterAll(() => db.$client.end());

let user = '';
const as = async (role: Role, projects: string[] = []) => { const session = await signIn(company, role, projects); user = session.userId; vi.mocked(currentIdentity).mockResolvedValue(session); };
const run = async (query: ReturnType<typeof sql>) => (await company.run((tx) => tx.execute(query))).rows;
const answerOf = async (response: Promise<Response>) => { const answer = await response; return { status: answer.status, body: await answer.json() }; };
const send = (body: unknown, method = 'POST') => new Request('https://app.test/', { method, body: JSON.stringify(body) });
const at = (id: string) => ({ params: Promise.resolve({ id }) });
const open = (more = {}) => answerOf(POST(send({ id: randomUUID(), project_id: company.project, starts_on: '2026-01-13', ends_on: '2026-01-14', ...more })));
const read = (id: string) => answerOf(READ(new Request('https://app.test/'), at(id)));
type Day = { project?: string; fraction?: string; wage?: number; overtime?: string };
const work = (employee: string, day: string, { project = company.project, fraction = '1', wage = employee === jose ? 40_000 : 35_000, overtime = '0' }: Day = {}) =>
  run(sql`insert into attendance (id, organization_id, created_by, employee_id, project_id, work_date, day_fraction, daily_wage_cents, overtime_hours, overtime_rate_cents) values (${randomUUID()}, ${company.id}, 'user', ${employee}, ${project}, ${day}, ${fraction}::numeric, ${wage}, ${overtime}::numeric, 5000)`);
const close = (id: string, body: object) => answerOf(CLOSE(send({ version: 1, ...body }), at(id)));
const cancel = (id: string, version: number) => answerOf(CANCEL(send({ version }), at(id)));
const sign = (id: string, file: string) => answerOf(SIGN(send({ signature_file_id: file }), at(id)));
const pay = (id: string, payment_method = 'cash') => answerOf(PAY(send({ payment_method }), at(id)));
const draw = async () => {
  const id = randomUUID();
  await run(sql`insert into files (id, organization_id, created_by, storage_key, original_name, mime_type, size_bytes, sha256, status) values (${id}, ${company.id}, ${user}, ${id}, 'firma.png', 'image/png', 10, ${'a'.repeat(64)}, 'ready')`);
  return id;
};
const status = async (id: string) => (await answerOf(PERIOD(new Request('https://app.test/'), at(id)))).body.status;
const money = () => run(sql`select id, project_id, category, description, total_cents::int as total, payment_method, status, source_type, source_id, occurred_on = (now() at time zone 'America/Mexico_City')::date as today from transactions order by folio`);
/** A closed period of the project, with the receipts of José and Miguel. */
const closed = async (more = {}) => { const { body } = await open(more); return (await close(body.id, { net_cents: body.net_cents })).body; };

test('paying a signed receipt takes out its net once, and the last one pays the period', async () => {
  await run(sql`insert into salary_advances (id, organization_id, created_by, employee_id, amount_cents, given_on) values (${randomUUID()}, ${company.id}, 'user', ${jose}, 20000, '2026-01-10')`);
  const { id: period, employees: [{ id: first }, { id: second }] } = await closed();
  const cost = await run(sql`select sum(amount_cents)::int as total from cost_entries`);
  expect((await pay(first)).body.error).toMatchObject({ code: 'INVALID_TRANSITION', message: 'Falta la firma de José.' });
  await sign(first, await draw());
  const [one, two] = await Promise.all([pay(first), pay(first)]);
  expect([one.status, two.status]).toEqual([200, 200]);
  expect(two.body).toEqual(one.body);
  expect(one.body).toMatchObject({ paid_at: expect.any(String), payment: { folio: expect.stringMatching(/^TRX-/), payment_method: 'cash' }, period_status: 'closed' });
  expect(await money()).toEqual([{ id: expect.any(String), project_id: company.project, category: 'labor', description: 'Pago a José', total: 47_500, payment_method: 'cash', status: 'approved', source_type: 'payroll', source_id: first, today: true }]);
  expect((await pay(first, 'transfer')).body.error.code).toBe('INVALID_TRANSITION');

  expect((await cancel(period, 2)).body.error.code).toBe('INVALID_TRANSITION');
  await sign(second, await draw());
  expect(await status(period)).toBe('closed');
  expect((await pay(second, 'transfer')).body.period_status).toBe('paid');
  expect(await status(period)).toBe('paid');
  // The days were charged when the period was closed.
  expect(await run(sql`select sum(amount_cents)::int as total from cost_entries`)).toEqual(cost);
  expect((await cancel(period, 3)).body.error.code).toBe('INVALID_TRANSITION');
  await as('admin');
  const movement = await answerOf(CANCEL_MOVEMENT(send({ version: 1, reason: 'Error de captura' }), at((await money())[0]!.id as string)));
  expect(movement.body.error.code).toBe('INVALID_TRANSITION');
});

test('two last receipts paid at the same time also pay the period', async () => {
  const { id: period, employees } = await closed({ project_id: null });
  for (const { id } of employees) await sign(id, await draw());
  expect((await Promise.all(employees.map(({ id }: { id: string }) => pay(id)))).map((one) => one.status)).toEqual([200, 200]);
  expect(await status(period)).toBe('paid');
  // The period of the whole company is of no project.
  expect((await money()).map(({ project_id }) => project_id)).toEqual([null, null]);
});

test('paying while the expenses of the project are saved stops neither', async () => {
  // One period for each day, so the payments do not wait for each other.
  const people: { id: string }[] = [];
  for (const day of ['2026-01-13', '2026-01-14']) people.push(...(await closed({ starts_on: day, ends_on: day })).employees);
  for (const { id } of people) await sign(id, await draw());
  const expense = () => answerOf(SPEND(send({ id: randomUUID(), type: 'expense', total_cents: 100, has_invoice: false, category: 'materials', payment_method: 'cash', description: 'Clavos', occurred_on: '2026-01-18', project_id: company.project })));
  const answers = await Promise.all([...people.map(({ id }) => pay(id)), ...Array.from({ length: 8 }, expense)]);
  expect(answers.map(({ status }) => status)).toEqual([...people.map(() => 200), ...Array(8).fill(201)]);
});

test('a receipt that only returns an advance is paid without money', async () => {
  await run(sql`insert into salary_advances (id, organization_id, created_by, employee_id, amount_cents, given_on) values (${randomUUID()}, ${company.id}, 'user', ${jose}, 900000, '2026-01-10')`);
  const [{ id }] = (await closed()).employees;
  await sign(id, await draw());
  const { body } = await pay(id);
  expect(body).toMatchObject({ net_cents: 0, paid_at: expect.any(String), payment: null });
  expect((await pay(id, 'transfer')).body).toEqual(body);
  expect(await money()).toEqual([]);
});

test('who only had absences does not stop the period from being paid', async () => {
  await run(sql`update attendance set day_fraction = 0, overtime_hours = 0 where employee_id = ${miguel}`);
  const { id: period, employees } = await closed();
  expect(employees.map(({ pay: { gross_cents } }: { pay: { gross_cents: number } }) => gross_cents > 0)).toEqual([true, false]);
  await sign(employees[0].id, await draw());
  expect((await pay(employees[0].id)).body.period_status).toBe('paid');
  await sign(employees[1].id, await draw());
  expect((await pay(employees[1].id)).body.period_status).toBe('paid');
  expect((await run(sql`select version from payroll_periods where id = ${period}`))[0]).toEqual({ version: 3 });
});

test('only who keeps the books pays, and never a cancelled period', async () => {
  const { id: period, employees: [{ id }] } = await closed();
  expect((await pay(id, 'card')).body.error.fields).toHaveProperty('payment_method');
  await as('manager', [company.project]);
  expect((await pay(id)).status).toBe(403);
  await as('accountant');
  await cancel(period, 2);
  expect((await pay(id)).body.error.code).toBe('INVALID_TRANSITION');
  expect((await read(id)).body).toMatchObject({ paid_at: null, payment: null, period_status: 'cancelled' });
});
