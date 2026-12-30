import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { GET as periodGet } from '@/app/api/finance/summary/route';
import { POST as PAY } from '@/app/api/receivables/[id]/payments/route';
import { GET as flowGet } from '@/app/api/reports/flow/route';
import { GET as summaryGet } from '@/app/api/projects/[id]/summary/route';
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

const as = async (role: Role, projects = [company.project]) => vi.mocked(currentIdentity).mockResolvedValue(await signIn(company, role, projects));
const run = (query: ReturnType<typeof sql>) => company.run((tx) => tx.execute(query)).then(({ rows }) => rows);
const add = async (table: string, fields: Record<string, unknown>) => {
  const row = { id: randomUUID(), organization_id: company.id, created_by: 'user', ...fields };
  await run(sql`insert into ${sql.identifier(table)} (${sql.join(Object.keys(row).map((name) => sql.identifier(name)), sql`, `)}) values (${sql.join(Object.values(row).map((value) => sql`${value}`), sql`, `)})`);
  return row.id;
};
const read = async (answer: Response) => ({ status: answer.status, body: await answer.json() });
const summary = async (id = company.project) => read(await summaryGet(new Request('https://app.test/'), { params: Promise.resolve({ id }) }));
const panel = async (query = '') => read(await periodGet(new Request(`https://app.test/?${query}`)));
const movement = (type: 'expense' | 'income', cents: number, status = 'approved', occurred_on = '2026-01-18', project_id: string | null = company.project) =>
  add('transactions', { type, status, decision_reason: ['rejected', 'cancelled'].includes(status) ? 'Motivo' : null, required_approver: status === 'pending' ? 'admin' : null, category: 'other', description: 'Movimiento', project_id, occurred_on, subtotal_cents: cents, tax_cents: 0, total_cents: cents, payment_method: 'cash', source_type: 'direct' });
const cost = (amount_cents: number, category = 'materials', source_type = 'transaction', project_id = company.project) =>
  add('cost_entries', { project_id, category, occurred_on: '2026-01-18', amount_cents, source_type, source_id: randomUUID() });
const plan = async (budget: number) => {
  await run(sql`update projects set contract_cents = 531_250_00 where id = ${company.project}`);
  const line = await add('budget_categories', { project_id: company.project, name: 'Cimentación', adjustment_cents: 25_000_00 });
  await add('budget_items', { project_id: company.project, budget_category_id: line, name: 'Zapata', unit: 'm3', quantity: '1', unit_cost_cents: budget - 25_000_00, unit_price_cents: 0, total_cost_cents: budget - 25_000_00, total_price_cents: 0 });
};
const order = async (status: string, quantity: string, received: string, price: number) => {
  const supplier = await add('suppliers', { name: 'Ferretería' });
  const [product, location] = [await add('products', { supplier_id: supplier, name: 'Cemento', unit: 'bulto', current_price_cents: price }), await add('inventory_locations', { name: 'Bodega', kind: 'warehouse' })];
  const id = await add('purchase_orders', { supplier_id: supplier, project_id: company.project, location_id: location, status });
  const item = await add('purchase_order_items', { order_id: id, product_id: product, product_name: 'Cemento', unit: 'bulto', quantity, unit_price_cents: price, total_cents: Math.round(Number(quantity) * price), received_quantity: received });
  if (received === '0') return;
  const reception_id = await add('receptions', { order_id: id, received_at: '2026-01-18T16:00:00Z', received_by: 'user' });
  await add('reception_items', { reception_id, order_item_id: item, ok_quantity: received, total_cents: Math.round(Number(received) * price) });
};

test('flow, cost and estimated profit are apart, and an advance is not profit', async () => {
  await plan(425_000_00);
  await cost(108_000_00);
  await cost(52_500_00, 'labor');
  await cost(30_000_00, 'other');
  await cost(-5_000_00, 'other', 'reversal');
  await movement('expense', 200_000_00);
  await movement('expense', 24_350_00, 'pending');
  await movement('expense', 9_00, 'rejected');
  await movement('expense', 9_00, 'cancelled');
  const sibling = randomUUID();
  await run(sql`insert into projects (id, organization_id, created_by, client_id, name, location, contract_cents, tax_rate, start_date, execution_days) select ${sibling}, organization_id, created_by, client_id, 'Otra obra', location, 100, tax_rate, start_date, execution_days from projects where id = ${company.project}`);
  for (const project of [sibling, null]) await movement('income', 1_00, 'approved', '2026-01-18', project);
  await cost(1_00, 'materials', 'transaction', sibling);
  const before = (await summary()).body;
  expect(before).toMatchObject({
    contract_cents: 531_250_00, budget_cents: 425_000_00, spent_cents: 185_500_00, committed_cents: 0, available_cents: 239_500_00, estimated_profit_cents: 106_250_00,
    cash: { in_cents: 0, out_cents: 200_000_00, flow_cents: -200_000_00 }, pending_expenses: { count: 1, total_cents: 24_350_00 },
    spent_by_category: [{ category: 'materials', amount_cents: 108_000_00 }, { category: 'labor', amount_cents: 52_500_00 }, { category: 'other', amount_cents: 25_000_00 }],
  });
  await movement('income', 308_125_00);
  const after = (await summary()).body;
  expect(after.cash).toEqual({ in_cents: 308_125_00, out_cents: 200_000_00, flow_cents: 108_125_00 });
  expect({ ...after, cash: before.cash }).toEqual(before);
});

test('a withholding is in no total of money, and nobody owes it', async () => {
  const id = await add('receivables', { debtor_name: 'Cliente', project_id: company.project, source_type: 'advance', description: 'Anticipo', due_date: '2026-01-05', subtotal_cents: 10_000_00, tax_cents: 1_600_00, total_cents: 11_600_00 });
  await PAY(new Request('https://app.test/', { method: 'POST', body: JSON.stringify({ id: randomUUID(), amount_cents: 11_475_00, withheld_cents: 125_00, paid_on: '2026-01-18', payment_method: 'transfer' }) }), { params: Promise.resolve({ id }) });
  const january = 'from=2026-01-01&to=2026-01-31';
  expect((await panel(january)).body).toMatchObject({ current: { cash_in_cents: 11_475_00, flow_cents: 11_475_00 }, receivable: { total_cents: 0 } });
  expect((await read(await flowGet(new Request(`https://app.test/?${january}`)))).body).toMatchObject({ cash_in_cents: 11_475_00, flow_cents: 11_475_00, advances_cents: 11_475_00 });
  expect((await summary()).body.cash.in_cents).toBe(11_475_00);
});

test('what was ordered and did not arrive is committed, and over the budget it lowers the profit', async () => {
  await plan(425_000_00);
  await cost(400_000_00);
  for (const status of ['draft', 'pending_approval', 'received', 'closed', 'rejected', 'cancelled']) await order(status, '10', '0', 100_00);
  await order('approved', '10', '0', 3_000_00);
  await order('partial', '10.5', '4', 1_000_01);
  await order('partial', '5', '7', 1_000_00);
  expect((await summary()).body).toMatchObject({ committed_cents: 36_500_07, available_cents: -11_500_07, estimated_profit_cents: 94_749_93 });
});

test('each role sees what it may, and a project without movements answers zeros', async () => {
  expect((await summary()).body).toMatchObject({ budget_cents: 0, spent_cents: 0, cash: { flow_cents: 0 }, pending_expenses: { count: 0, total_cents: 0 }, spent_by_category: [] });
  await as('manager');
  expect((await summary()).body).toHaveProperty('estimated_profit_cents', null); // without a budget there is no cost to compare
  await as('accountant', []);
  expect((await summary()).body).toHaveProperty('estimated_profit_cents', null); // without a budget there is no cost to compare
  await as('resident');
  expect((await summary()).body).toEqual({ id: company.project, status: 'active', start_date: '2026-01-05', execution_days: 30 });
  for (const role of ['manager', 'resident'] as const) {
    await as(role, []);
    expect((await summary()).status).toBe(404);
  }
  company = await createCompany(db);
  const other = company.project;
  company = await createCompany(db);
  await as('admin');
  expect((await summary(other)).status).toBe(404);
});

test('the panel shows the flow of a period next to the one before', async () => {
  await movement('income', 485_000_00, 'approved', '2026-01-01');
  await movement('expense', 300_000_00, 'approved', '2026-01-31');
  await movement('expense', 12_000_00, 'approved', '2026-01-20', null);
  await movement('expense', 24_350_00, 'pending', '2026-01-26');
  await movement('income', 7_00, 'cancelled', '2026-01-26');
  await movement('income', 100_000_00, 'approved', '2025-12-31');
  await movement('expense', 150_000_00, 'approved', '2025-12-01');
  await movement('income', 1_00, 'approved', '2025-11-30');
  await movement('income', 1_00, 'approved', '2026-02-01');
  const january = 'from=2026-01-01&to=2026-01-31';
  expect((await panel(january)).body).toMatchObject({
    current: { from: '2026-01-01', to: '2026-01-31', cash_in_cents: 485_000_00, cash_in_count: 1, cash_out_cents: 312_000_00, cash_out_count: 2, flow_cents: 173_000_00 },
    previous: { from: '2025-12-01', to: '2025-12-31', cash_in_cents: 100_000_00, cash_out_cents: 150_000_00, flow_cents: -50_000_00 },
  });
  expect((await panel(`${january}&project_id=${company.project}`)).body.current.cash_out_cents).toBe(300_000_00);
  await as('manager');
  expect((await panel(january)).body.current.cash_out_cents).toBe(300_000_00);
  await as('manager', []);
  expect((await panel(january)).body.current).toMatchObject({ cash_in_cents: 0, cash_out_cents: 0, flow_cents: 0 });
  expect((await panel(`${january}&project_id=${company.project}`)).body.current.cash_in_cents).toBe(0);
  await as('resident');
  expect((await panel(january)).status).toBe(403);
});

test('a cancelled project says what came in, went out and is still owed, and no estimated profit', async () => {
  await plan(425_000_00);
  await movement('income', 300_000_00);
  await movement('expense', 200_000_00);
  const debt = (fields: object) => add('receivables', { debtor_name: 'Familia García', source_type: 'other', description: 'Barda', project_id: company.project, due_date: '2026-01-01', subtotal_cents: 100_00, tax_cents: 16_00, total_cents: 116_00, ...fields });
  await debt({ paid_cents: 16_00, status: 'partial' });
  await debt({ status: 'cancelled' });
  await add('payables', { supplier_id: await add('suppliers', { name: 'Ferretería' }), project_id: company.project, due_date: '2026-01-01', subtotal_cents: 50_00, tax_cents: 8_00, total_cents: 58_00 });
  const active = (await summary()).body;
  // What is charged apart from the contract is not in the estimated profit.
  expect(active).toMatchObject({ estimated_profit_cents: 106_250_00, extras_cents: 100_00 });
  expect(active).not.toHaveProperty('owed');
  await run(sql`update projects set status = 'cancelled', status_reason = 'El cliente se fue' where id = ${company.project}`);
  await as('manager');
  expect((await summary()).body).toMatchObject({ estimated_profit_cents: null, cash: { in_cents: 300_000_00, out_cents: 200_000_00 }, owed: { receivable_cents: 100_00, payable_cents: 58_00 } });
});

test('the panel shows what is owed today, whatever the period', async () => {
  const debt = (fields: object) => add('receivables', { debtor_name: 'Familia García', source_type: 'other', description: 'Renta', project_id: company.project, due_date: '2020-01-01', subtotal_cents: 100_00, total_cents: 100_00, ...fields });
  await debt({ paid_cents: 40_00, status: 'partial' });
  await debt({ due_date: '2098-05-02' });
  await debt({ due_date: '2098-05-01', project_id: null });
  await debt({ paid_cents: 100_00, status: 'paid' });
  await debt({ status: 'cancelled' });
  await add('payables', { supplier_id: await add('suppliers', { name: 'Ferretería' }), project_id: company.project, due_date: '2020-01-01', subtotal_cents: 50_00, tax_cents: 8_00, total_cents: 58_00 });
  expect((await panel('from=2001-01-01&to=2001-01-31')).body).toMatchObject({ receivable: { total_cents: 260_00, overdue_cents: 60_00, next_due_date: '2098-05-01' }, payable: { total_cents: 58_00, overdue_cents: 58_00, next_due_date: null } });
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City' }).format(new Date());
  await debt({ due_date: today });
  await as('manager');
  expect((await panel()).body.receivable).toEqual({ total_cents: 260_00, overdue_cents: 60_00, next_due_date: today });
});

test('without dates the panel answers this month, and a wrong period is explained', async () => {
  const { from, to } = (await panel()).body.current;
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City' }).format(new Date());
  expect([from, to.slice(0, 7)]).toEqual([`${today.slice(0, 7)}-01`, today.slice(0, 7)]);
  for (const wrong of ['from=2026-01-01', 'from=2026-02-01&to=2026-01-01', 'from=ayer&to=hoy', 'from=0001-01-01&to=2026-01-01', 'project_id=x']) expect((await panel(wrong)).body.error.code).toBe('VALIDATION_FAILED');
});
