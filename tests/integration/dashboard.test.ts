import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { GET } from '@/app/api/dashboard/route';
import { GET as FINANCE } from '@/app/api/finance/summary/route';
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
  await as('admin');
});
afterAll(() => db.$client.end());

let user = '';
const as = async (role: Role, projects = [company.project]) => { const session = await signIn(company, role, projects); user = session.userId; vi.mocked(currentIdentity).mockResolvedValue(session); };
const run = (query: ReturnType<typeof sql>) => company.run((tx) => tx.execute(query)).then(({ rows }) => rows);
const add = async (table: string, fields: Record<string, unknown>) => {
  const row = { id: randomUUID(), organization_id: company.id, created_by: 'user', ...fields };
  await run(sql`insert into ${sql.identifier(table)} (${sql.join(Object.keys(row).map((name) => sql.identifier(name)), sql`, `)}) values (${sql.join(Object.values(row).map((value) => sql`${value}`), sql`, `)})`);
  return row.id;
};
const read = async (answer: Response) => ({ status: answer.status, body: await answer.json() });
const ask = async (query = '') => read(await GET(new Request(`https://app.test/?${query}`)));
const today = async (days = 0) => ((await run(sql`select ((now() at time zone timezone)::date + ${days}::int)::text as day from organizations where id = ${company.id}`))[0] as { day: string }).day;
const movement = async (type: 'expense' | 'income', cents: number, more: Record<string, unknown> = {}) =>
  add('transactions', { type, status: 'approved', category: 'other', description: 'Movimiento', project_id: company.project, occurred_on: await today(), subtotal_cents: cents, tax_cents: 0, total_cents: cents, payment_method: 'cash', source_type: 'direct', ...more });
const pending = (more = {}) => movement('expense', 24_350_00, { status: 'pending', required_approver: 'manager', description: 'Renta de retroexcavadora', ...more });
const receivable = async (days: number, more = {}) => add('receivables', { debtor_name: 'Familia García', project_id: company.project, source_type: 'advance', description: 'Anticipo', due_date: await today(days), subtotal_cents: 100_00, tax_cents: 16_00, total_cents: 116_00, paid_cents: 16_00, status: 'partial', ...more });
const worker = async (kind: string, project: string | null, status = 'active') => {
  const id = await add('employees', { name: 'José', category: 'Albañil', kind, status, daily_wage_cents: 400_00, ...(status === 'terminated' && { terminated_on: await today() }) });
  if (project) await add('employee_projects', { employee_id: id, project_id: project });
  return id;
};
const project = async (name: string, status = 'active') => {
  const id = randomUUID();
  await run(sql`insert into projects (id, organization_id, created_by, client_id, name, location, contract_cents, tax_rate, start_date, execution_days, status, status_reason) select ${id}, organization_id, created_by, client_id, ${name}, location, 1000000, tax_rate, start_date, execution_days, ${status}, ${status === 'active' ? null : 'Motivo'} from projects where id = ${company.project}`);
  return id;
};
const kinds = ({ attention }: { attention: { items: { kind: string }[] } }) => attention.items.map(({ kind }) => kind).filter((kind) => kind !== 'attendance').sort();

test('the totals are those of the movements and of the finance panel', async () => {
  await movement('income', 485_000_00);
  await movement('expense', 312_000_00);
  await movement('expense', 1_00, { status: 'rejected', decision_reason: 'Motivo' });
  await receivable(20);
  const { body } = await ask();
  expect(body.money.current).toMatchObject({ cash_in_cents: 485_000_00, cash_out_cents: 312_000_00, flow_cents: 173_000_00, cash_in_count: 1, cash_out_count: 1 });
  expect(body.money.receivable.total_cents).toBe(100_00);
  expect(body.money).toEqual((await read(await FINANCE(new Request('https://app.test/')))).body);
  expect(Date.parse(body.generated_at)).toBeGreaterThan(Date.now() - 60_000);

  const year = (await ask('period=year')).body.money.current;
  expect([year.from.slice(5), year.to.slice(5)]).toEqual(['01-01', '12-31']);
  expect((await ask('period=week')).body.error.code).toBe('VALIDATION_FAILED');
});

test('three projects take as many queries as one, because planning each one is what takes the time', async () => {
  await ask();
  const query = vi.spyOn(pg.Client.prototype, 'query');
  try {
    await ask();
    const withOne = query.mock.calls.length;
    await project('Casa Robles');
    await project('Casa Pinos');
    query.mockClear();
    const { body } = await ask();
    expect(body.projects.latest).toHaveLength(3);
    expect(withOne).toBeGreaterThan(5);
    expect(query.mock.calls.length).toBe(withOne);
  } finally {
    query.mockRestore();
  }
});

test('it shows the three active projects with the latest activity, and what each one leaves', async () => {
  const names = ['Bodega Norte', 'Remodelación', 'Oficinas'];
  const ids = [];
  for (const name of names) ids.push(await project(name));
  await project('Terminada', 'completed');
  for (const [i, id] of ids.entries()) await run(sql`insert into audit_log (id, organization_id, created_by, action, entity_type, entity_id, project_id, summary, changes, created_at) values (${randomUUID()}, ${company.id}, 'user', 'project.update', 'project', ${id}, ${id}, 'Cambió una obra.', '{}', now() + ${i}::int * interval '1 minute')`);
  await movement('income', 5_800_00, { project_id: ids[2], category: 'advance', subtotal_cents: 5_000_00, tax_cents: 800_00 });
  const { projects } = (await ask()).body;
  expect(projects.count).toBe(4);
  expect(projects.latest.map(({ name }: { name: string }) => name)).toEqual(['Oficinas', 'Remodelación', 'Bodega Norte']);
  expect(projects.latest[0].money).toEqual({ contract_cents: 10_000_00, collected_cents: 5_000_00, budget_cents: 0, spent_cents: 0, committed_cents: 0, estimated_profit_cents: null, physical_progress: null, financial_progress: '0.5', is_out_of_step: false });
  const one = (await ask(`project_id=${ids[0]}`)).body;
  expect([one.projects.count, one.money.current.cash_in_cents]).toEqual([1, 0]);
});

test('each role sees what is for it, and a resident sees no money', async () => {
  const other = await project('Otra obra');
  await movement('income', 100_00);
  await movement('income', 900_00, { project_id: other });
  await worker('site', company.project);
  await worker('site', other);
  await worker('office', null);
  await worker('site', company.project, 'terminated');
  await add('assets', { name: 'Revolvedora', status: 'in_use' });
  const employee = await worker('site', null);
  const period = await add('payroll_periods', { project_id: other, starts_on: '2026-01-01', ends_on: '2026-01-07', status: 'closed' });
  await add('payroll_items', { period_id: period, employee_id: employee, full_days: 1, half_days: 0, overtime_hours: 0, gross_cents: 400_00, deductions_cents: 0, net_cents: 400_00 });

  const admin = (await ask()).body;
  expect(admin.people).toEqual({ site: 3, office: 1, payroll_to_pay_cents: 400_00 });
  expect(admin.equipment).toMatchObject({ in_use: 1, rented: 0 });
  expect(admin.fleet).toEqual({ active: 0, failure: 0, maintenance: 0, inactive: 0, in_transit: 0 });
  await as('accountant', []);
  expect((await ask()).body).toMatchObject({ money: { current: { cash_in_cents: 1_000_00 } }, projects: { count: 2 }, people: { payroll_to_pay_cents: 400_00 } });
  await as('manager');
  expect((await ask()).body).toMatchObject({ money: { current: { cash_in_cents: 100_00 } }, projects: { count: 1 }, people: { payroll_to_pay_cents: 0 } });
  await as('resident');
  const resident = (await ask()).body;
  expect(resident).toMatchObject({ money: null, equipment: null, people: { site: 1, office: 0, payroll_to_pay_cents: null }, projects: { count: 1, latest: [{ id: company.project, money: null }] } });
  expect(JSON.stringify(resident)).not.toMatch(/contract|spent|profit/);
  for (const role of ['manager', 'resident'] as const) { await as(role); expect((await ask(`project_id=${other}`)).status).toBe(404); }
  await as('resident', []);
  expect((await ask()).body).toMatchObject({ projects: { count: 0, latest: [] }, people: { site: 0 }, attention: { count: 0, items: [] } });
});

test('what needs attention goes to who can do something about it', async () => {
  const other = await project('Otra obra');
  await receivable(2);
  await receivable(6);
  await receivable(7);
  await receivable(-1, { paid_cents: 116_00, status: 'paid' });
  const line = await add('budget_categories', { project_id: company.project, name: 'Cimentación', adjustment_cents: 100_00 });
  await add('budget_categories', { project_id: company.project, name: 'Muros', adjustment_cents: 100_00 });
  await add('cost_entries', { project_id: company.project, budget_category_id: line, category: 'materials', occurred_on: await today(), amount_cents: 135_00, source_type: 'transaction', source_id: randomUUID() });
  await pending();
  await pending({ required_approver: 'admin' });
  await pending({ project_id: other });

  const { items } = (await ask()).body.attention;
  expect(kinds({ attention: { items } })).toEqual(['approval', 'approval', 'approval', 'budget', 'receivable', 'receivable']);
  expect(items.filter(({ kind }: { kind: string }) => kind === 'receivable').map(({ severity, amount_cents }: { severity: string; amount_cents: number }) => [severity, amount_cents])).toEqual([['critical', 100_00], ['warning', 100_00]]);
  expect(items.find(({ kind }: { kind: string }) => kind === 'budget')).toMatchObject({ severity: 'critical', id: line, title: 'Cimentación', amount_cents: 35_00, project_id: company.project });

  await as('manager');
  await pending({ created_by: user });
  expect(kinds((await ask()).body)).toEqual(['approval', 'budget']);
  await as('accountant', []);
  expect(kinds((await ask()).body)).toEqual(['receivable', 'receivable']);
  await as('resident');
  await movement('expense', 50_00, { status: 'rejected', decision_reason: 'Falta la factura', created_by: user });
  await movement('expense', 50_00, { status: 'rejected', decision_reason: 'Falta la factura' });
  expect(kinds((await ask()).body)).toEqual(['correction']);
});

test('a list that is missing at 10:00 on a working day is critical', async () => {
  const employee = await worker('site', company.project);
  await project('Sin gente');
  // The hour of the company is moved instead of the clock of the database.
  const [{ zone, sunday }] = (await run(sql`
    select name as zone, extract(isodow from now() at time zone name) = 7 as sunday from pg_timezone_names where name ~ '^Etc/GMT[+-]' and extract(hour from now() at time zone name) between 10 and 22 order by extract(isodow from now() at time zone name) limit 1`)) as [{ zone: string; sunday: boolean }];
  await run(sql`update organizations set timezone = ${zone} where id = ${company.id}`);
  const missing = async () => (await ask()).body.attention.items.filter(({ kind }: { kind: string }) => kind === 'attendance');
  expect(await missing()).toEqual(sunday ? [] : [{ kind: 'attendance', severity: 'critical', id: company.project, project_id: company.project, project_name: 'Casa de prueba', title: 'Casa de prueba', amount_cents: null, date: await today() }]);
  await add('attendance', { employee_id: employee, project_id: company.project, work_date: await today(), day_fraction: '1', daily_wage_cents: 0 });
  expect(await missing()).toEqual([]);
  const [{ zone: early }] = (await run(sql`select name as zone from pg_timezone_names where name ~ '^Etc/GMT[+-]' and extract(hour from now() at time zone name) < 10 limit 1`)) as [{ zone: string }];
  await run(sql`delete from attendance`);
  await run(sql`update organizations set timezone = ${early} where id = ${company.id}`);
  expect(await missing()).toEqual([]);
});

test('the start of a resident is the day of the work, with only their own expenses', async () => {
  const other = await project('Otra obra');
  const [jose, tomas] = [await worker('site', company.project), await worker('site', company.project)];
  await run(sql`update employees set name = 'Tomás Vega' where id = ${tomas}`);
  await as('resident');
  const day = async () => (await ask()).body.day;
  expect(await day()).toEqual({ projects: [{ id: company.project, name: 'Casa de prueba', expected: 2, present: 0, absent: null, log: null }], expenses: [] });

  for (const [employee_id, day_fraction] of [[jose, '0.5'], [tomas, '0']]) await add('attendance', { employee_id, project_id: company.project, work_date: await today(), day_fraction, daily_wage_cents: 0 });
  const log = await add('daily_logs', { project_id: company.project, log_date: await today(), weather: 'sunny' });
  await add('daily_logs', { project_id: company.project, log_date: await today(-1), weather: 'sunny' });
  await pending({ created_by: user });
  await pending({ created_by: user, project_id: other });
  await pending();
  const now = await day();
  expect(now.projects).toEqual([{ id: company.project, name: 'Casa de prueba', expected: 2, present: 1, absent: ['Tomás Vega'], log: { id: log, status: 'draft' } }]);
  expect(now.expenses).toEqual([{ id: expect.any(String), project_id: company.project, description: 'Renta de retroexcavadora', total_cents: 24_350_00, status: 'pending', occurred_on: await today() }]);
  for (let i = 1; i < 4; i += 1) await pending({ created_by: user, description: `Gasto ${i}`, created_at: new Date(Date.now() + i * 1000).toISOString() });
  expect((await day()).expenses.map(({ description }: { description: string }) => description)).toEqual(['Gasto 3', 'Gasto 2', 'Gasto 1']);
  await as('manager');
  const manager = (await ask()).body;
  expect(manager).toMatchObject({ day: null, organization_id: company.id, user_id: user });
});

test('an order goes over the budget of an exempt project with its VAT, and not over the one of a general project', async () => {
  const line = await add('budget_categories', { project_id: company.project, name: 'Cimentación', adjustment_cents: 110_00 });
  const supplier_id = await add('suppliers', { name: 'Materiales del Centro' });
  const product_id = await add('products', { supplier_id, name: 'Cemento', unit: 'bulto', current_price_cents: 10_00 });
  const [{ id: location_id }] = (await run(sql`select id from inventory_locations where project_id = ${company.project}`)) as [{ id: string }];
  const order_id = await add('purchase_orders', { supplier_id, project_id: company.project, location_id, tax_rate: 0.16, status: 'approved', folio: 'PED-2026-0001', subtotal_cents: 100_00, tax_cents: 16_00, total_cents: 116_00 });
  await add('purchase_order_items', { order_id, product_id, budget_category_id: line, product_name: 'Cemento', unit: 'bulto', quantity: 10, unit_price_cents: 10_00, total_cents: 100_00 });
  expect(kinds((await ask()).body)).toEqual([]);
  await run(sql`update projects set tax_kind = 'exempt', tax_rate = 0 where id = ${company.project}`);
  const { items } = (await ask()).body.attention;
  expect(items.find(({ kind }: { kind: string }) => kind === 'budget')).toMatchObject({ id: line, amount_cents: 6_00 });
});
