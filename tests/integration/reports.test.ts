import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { GET as CLIENTS } from '@/app/api/reports/clients/route';
import { GET as FLOW } from '@/app/api/reports/flow/route';
import type { Role } from '@/core/shared/permissions';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { currentIdentity } from '@/lib/server/session';
import { createCompany, signIn } from './fixtures';

vi.mock('@/lib/server/session', () => ({ currentIdentity: vi.fn(async () => null) }));

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
let company: Awaited<ReturnType<typeof createCompany>>;
let other = '';
beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  vi.stubEnv('DATABASE_URL', url);
});
beforeEach(async () => {
  company = await createCompany(db);
  other = randomUUID();
  await run(sql`insert into projects (id, organization_id, created_by, client_id, name, location, contract_cents, tax_rate, start_date, execution_days, status) select ${other}, organization_id, 'user', client_id, 'Bodega de prueba', 'Puebla', 85000000, 0.16, '2026-01-05', 30, 'active' from projects where id = ${company.project}`);
  await run(sql`update projects set contract_cents = 53125000, status = 'active' where id = ${company.project}`);
  await as('admin');
});
afterAll(() => db.$client.end());

const as = async (role: Role, projects = [company.project]) => vi.mocked(currentIdentity).mockResolvedValue(await signIn(company, role, projects));
const run = async (query: ReturnType<typeof sql>) => (await company.run((tx) => tx.execute(query))).rows;
const answerOf = async (response: Promise<Response>) => { const answer = await response; return { status: answer.status, body: await answer.json() }; };
const january = 'from=2026-01-01&to=2026-01-31';
const flow = (query = january) => answerOf(FLOW(new Request(`https://app.test/?${query}`)));
const clients = () => answerOf(CLIENTS(new Request('https://app.test/')));
const movement = (type: string, category: string, cents: number, { day = '2026-01-18', project = company.project as string | null, status = 'approved', payment = null as string | null } = {}) => run(sql`
  insert into transactions (id, organization_id, created_by, type, folio, project_id, category, description, occurred_on, subtotal_cents, tax_cents, total_cents, payment_method, has_invoice, status, required_approver, decision_reason, source_type, source_id)
  values (${randomUUID()}, ${company.id}, 'user', ${type}, ${randomUUID()}, ${project}, ${category}, 'Movimiento', ${day}, ${cents}, 0, ${cents}, 'transfer', false, ${status}, ${status === 'pending' ? 'manager' : null}, ${status === 'cancelled' ? 'Repetido' : null}, ${payment ? 'receivable_payment' : 'direct'}, ${payment})`);

test('the flow of the month goes by category, with the advances apart', async () => {
  for (const [category, cents] of [['estimate', 280_000_00], ['advance', 200_000_00], ['other', 5_000_00]] as const) await movement('income', category, cents);
  for (const [category, cents] of [['materials', 100_000_00], ['materials', 65_000_00], ['labor', 120_000_00], ['tools', 15_000_00], ['transport', 8_000_00], ['other', 4_000_00]] as const) await movement('expense', category, cents);
  await movement('income', 'other', 1_00, { day: '2026-02-01' });
  await movement('expense', 'other', 1_00, { status: 'pending' });
  await movement('expense', 'other', 1_00, { status: 'cancelled' });
  const { body } = await flow();
  expect(body).toMatchObject({ from: '2026-01-01', to: '2026-01-31', cash_in_cents: 485_000_00, cash_out_cents: 312_000_00, flow_cents: 173_000_00, advances_cents: 200_000_00 });
  expect(body.collected).toEqual([{ category: 'estimate', total_cents: 280_000_00 }, { category: 'advance', total_cents: 200_000_00 }, { category: 'other', total_cents: 5_000_00 }]);
  expect(body.spent.map((one: { category: string }) => one.category)).toEqual(['materials', 'labor', 'tools', 'transport', 'other']);
  expect(body.spent[0].total_cents).toBe(165_000_00);
});

test('each active project says what it would leave, and going over the budget lowers it', async () => {
  const category = randomUUID();
  await run(sql`insert into budget_categories (id, organization_id, created_by, project_id, name, adjustment_cents) values (${category}, ${company.id}, 'user', ${company.project}, 'Obra', 42500000)`);
  const result = async () => (await flow()).body.projects.find((one: { id: string }) => one.id === company.project);
  expect(await result()).toEqual({ id: company.project, name: 'Casa de prueba', contract_cents: 531_250_00, cost_cents: 425_000_00, estimated_profit_cents: 106_250_00, margin: '0.2000' });
  await run(sql`insert into cost_entries (id, organization_id, created_by, project_id, budget_category_id, category, occurred_on, amount_cents, source_type, source_id) values (${randomUUID()}, ${company.id}, 'user', ${company.project}, ${category}, 'materials', '2026-01-10', 45000000, 'transaction', ${randomUUID()})`);
  expect(await result()).toMatchObject({ cost_cents: 450_000_00, estimated_profit_cents: 81_250_00 });
  const [supplier, order, product, place, line, reception] = Array.from({ length: 6 }, () => randomUUID()) as [string, string, string, string, string, string];
  await run(sql`insert into suppliers (id, organization_id, created_by, name) values (${supplier}, ${company.id}, 'user', 'Materiales')`);
  await run(sql`insert into products (id, organization_id, created_by, supplier_id, name, unit, current_price_cents) values (${product}, ${company.id}, 'user', ${supplier}, 'Cemento', 'saco', 100000)`);
  await run(sql`insert into inventory_locations (id, organization_id, created_by, name, kind) values (${place}, ${company.id}, 'user', 'Bodega', 'warehouse')`);
  await run(sql`insert into purchase_orders (id, organization_id, created_by, supplier_id, project_id, location_id, status) values (${order}, ${company.id}, 'user', ${supplier}, ${company.project}, ${place}, 'partial')`);
  await run(sql`insert into purchase_order_items (id, organization_id, created_by, order_id, product_id, product_name, unit, quantity, received_quantity, unit_price_cents, total_cents) values (${line}, ${company.id}, 'user', ${order}, ${product}, 'Cemento', 'saco', 10, 4, 100000, 1000000)`);
  await run(sql`insert into receptions (id, organization_id, created_by, order_id, received_at, received_by) values (${reception}, ${company.id}, 'user', ${order}, now(), 'user')`);
  await run(sql`insert into reception_items (id, organization_id, created_by, reception_id, order_item_id, ok_quantity, total_cents) values (${randomUUID()}, ${company.id}, 'user', ${reception}, ${line}, 4, 400000)`);
  expect(await result()).toMatchObject({ cost_cents: 456_000_00 });
  await run(sql`update projects set status = 'suspended' where id = ${company.project}`);
  expect(await result()).toBeUndefined();
});

test('a project without a budget has no estimated cost, profit nor margin', async () => {
  const { body } = await flow();
  expect(body.projects.find((one: { id: string }) => one.id === company.project)).toEqual({ id: company.project, name: 'Casa de prueba', contract_cents: 531_250_00, cost_cents: null, estimated_profit_cents: null, margin: null });
});

test('each client says what was agreed, paid and is still owed', async () => {
  const account = async (total: number, paid: number, status: string, { project = company.project as string | null, client = true } = {}) => {
    const [id, payment] = [randomUUID(), randomUUID()];
    await run(sql`insert into receivables (id, organization_id, created_by, client_id, debtor_name, project_id, source_type, description, due_date, subtotal_cents, total_cents, paid_cents, status)
      select ${id}, ${company.id}, 'user', case when ${client} then client_id end, 'Quien debe', ${project}, 'other', 'Cuenta', '2026-01-05', ${total}, ${total}, ${paid}, ${status} from projects where id = ${company.project}`);
    if (!paid) return;
    await run(sql`insert into receivable_payments (id, organization_id, created_by, receivable_id, amount_cents, subtotal_cents, tax_cents, paid_on, payment_method) values (${payment}, ${company.id}, 'user', ${id}, ${paid}, ${paid}, 0, '2026-01-18', 'transfer')`);
    await movement('income', 'other', paid, { project, payment });
  };
  await account(100_00, 40_00, 'partial');
  await account(50_00, 50_00, 'paid');
  await account(70_00, 0, 'cancelled');
  await account(30_00, 10_00, 'partial', { project: null });
  await account(500_00, 500_00, 'paid', { client: false }); // somebody else, in the same project
  await movement('income', 'advance', 7_00); // recorded without an account
  expect((await clients()).body.data).toMatchObject([{ name: 'Cliente ficticio', projects: 2, contract_cents: 1_602_250_00, collected_cents: 107_00, pending_cents: 80_00 }]);
  await as('manager');
  expect((await clients()).body.data).toMatchObject([{ projects: 1, contract_cents: 616_250_00, collected_cents: 97_00, pending_cents: 60_00 }]);
});

test('a manager gets only their projects, and a resident nothing', async () => {
  await movement('income', 'other', 100_00);
  await movement('income', 'other', 900_00, { project: other });
  await movement('income', 'other', 5_00, { project: null });
  expect((await flow()).body.cash_in_cents).toBe(1_005_00);
  expect((await flow(`${january}&project_id=${other}`)).body).toMatchObject({ cash_in_cents: 900_00, projects: [{ id: other }] });
  await as('manager');
  expect((await flow()).body).toMatchObject({ cash_in_cents: 100_00, projects: [{ id: company.project }] });
  expect((await flow(`${january}&project_id=${other}`)).body).toMatchObject({ cash_in_cents: 0, projects: [] });
  await as('resident');
  expect([(await flow()).status, (await clients()).status]).toEqual([403, 403]);
});

test('a period needs both dates in order, and without them it is this month', async () => {
  for (const wrong of ['from=2026-01-01', 'from=2026-02-01&to=2026-01-01', 'from=ayer&to=hoy']) expect((await flow(wrong)).status).toBe(422);
  const { body } = await flow('');
  const month = (await run(sql`select to_char(now() at time zone timezone, 'YYYY-MM') as month from organizations where id = ${company.id}`))[0]!.month;
  expect([body.from, body.to.slice(0, 7)]).toEqual([`${month}-01`, month]);
});
