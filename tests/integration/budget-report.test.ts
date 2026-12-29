import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { GET as dashboardGet } from '@/app/api/dashboard/route';
import { GET as reportGet } from '@/app/api/projects/[id]/budget-report/route';
import { GET as summaryGet } from '@/app/api/projects/[id]/summary/route';
import { getAuthContext } from '@/core/access/application/get-auth-context';
import { receiveOrder } from '@/core/orders/application/receive-order';
import type { Role } from '@/core/shared/permissions';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { projectResults } from '@/db/reports';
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
const params = () => Promise.resolve({ id: company.project });
const summary = async () => (await read(await summaryGet(new Request('https://app.test/'), { params: params() }))).body;
const report = async (query = '') => read(await reportGet(new Request(`https://app.test/${query}`), { params: params() }));
const line = (name: string, budget: number) => add('budget_categories', { project_id: company.project, name, adjustment_cents: budget });
const cost = (amount_cents: number, budget_category_id: string | null, occurred_on = '2026-01-17') => add('cost_entries', { project_id: company.project, budget_category_id, category: 'labor', occurred_on, amount_cents, source_type: 'payroll_item', source_id: randomUUID() });
/** An order of 10 sacks of 100 pesos. */
async function order(budget_category_id: string | null, status = 'approved', part: Record<string, unknown> = {}) {
  const supplier_id = await add('suppliers', { name: 'Ferretería' });
  const material_id = await add('materials', { name: `Cemento ${randomUUID()}`, unit: 'bulto' });
  const product_id = await add('products', { supplier_id, material_id, name: 'Cemento', unit: 'bulto', current_price_cents: 100_00 });
  const [{ id: location_id }] = await run(sql`select id from inventory_locations where project_id = ${company.project}`) as [{ id: string }];
  const id = await add('purchase_orders', { supplier_id, project_id: company.project, location_id, status, folio: `PED-${randomUUID()}`, tax_rate: 0.16, subtotal_cents: 1_000_00, tax_cents: 160_00, total_cents: 1_160_00 });
  return { id, item: await add('purchase_order_items', { order_id: id, product_id, budget_category_id, product_name: 'Cemento gris', unit: 'bulto', quantity: 10, unit_price_cents: 100_00, total_cents: 1_000_00, ...part }) };
}
const receive = async (id: string, order_item_id: string, ok_quantity: string) => receiveOrder(await getAuthContext(await signIn(company, 'admin')), id, { id: randomUUID(), received_at: '2026-01-20T16:00:00Z', items: [{ order_item_id, ok_quantity }] }, db);
const amounts = (one: Record<string, unknown>) => [one.name, one.budget_cents, one.spent_cents, one.committed_cents, one.available_cents, one.status];

test('each line says what it was expected to cost, what it cost and what is ordered', async () => {
  const [base, frame, walls, finish] = [await line('Cimentación', 95_000_00), await line('Estructura', 140_000_00), await line('Albañilería', 1_000_00), await line('Acabados', 0)];
  await add('budget_items', { project_id: company.project, budget_category_id: finish, name: 'Pintura', unit: 'm2', quantity: '1', unit_cost_cents: 75_000_00, unit_price_cents: 0, total_cost_cents: 75_000_00, total_price_cents: 0 });
  await cost(98_500_00, base);
  await cost(62_000_00, frame);
  await order(frame);
  await order(walls);
  for (const status of ['draft', 'pending_approval', 'cancelled', 'closed']) await order(finish, status);
  const { body } = await report();
  expect(body.lines.map(amounts)).toEqual([
    ['Cimentación', 95_000_00, 98_500_00, 0, -3_500_00, 'over'], ['Estructura', 140_000_00, 62_000_00, 1_000_00, 77_000_00, 'on_track'], ['Albañilería', 1_000_00, 0, 1_000_00, 0, 'exhausted'],
    ['Acabados', 75_000_00, 0, 0, 75_000_00, 'not_started'], ['Sin partida', 0, 0, 0, 0, 'not_started']]);
  expect(body.totals).toEqual({ budget_cents: 311_000_00, spent_cents: 160_500_00, committed_cents: 2_000_00, available_cents: 148_500_00, status: 'on_track' });
});

test('what is received stops being ordered and is spent, never both', async () => {
  const base = await line('Cimentación', 5_000_00);
  const { id, item } = await order(base);
  const now = async () => amounts((await report()).body.lines[0]).slice(2, 5);
  expect(await now()).toEqual([0, 1_000_00, 4_000_00]);
  await receive(id, item, '4');
  expect(await now()).toEqual([400_00, 600_00, 4_000_00]);
  await receive(id, item, '6');
  expect(await now()).toEqual([1_000_00, 0, 4_000_00]);
});

test('a part that arrives and the part that is missing add up to the order, to the cent', async () => {
  const base = await line('Cimentación', 5_000_00);
  const { id, item } = await order(base, 'approved', { quantity: 2, unit_price_cents: 33_33, total_cents: 66_66 });
  // Half a sack costs 16.665, and the other one and a half 49.995: rounded apart they would be 66.67.
  await receive(id, item, '0.5');
  expect(amounts((await report()).body.lines[0]).slice(2, 4)).toEqual([16_67, 49_99]);
  expect(await summary()).toMatchObject({ spent_cents: 16_67, committed_cents: 49_99 });
  const [result] = await company.run((tx) => projectResults(tx, {}));
  expect(result).toMatchObject({ spent_cents: 16_67, committed_cents: 49_99 });
  // With a budget of 66.66 it is spent, not exceeded.
  await run(sql`update budget_categories set adjustment_cents = 6666 where id = ${base}`);
  expect((await (await dashboardGet(new Request('https://app.test/'))).json()).attention.items.filter(({ kind }: { kind: string }) => kind === 'budget')).toEqual([]);
});

test('what has no line is apart, and everything adds up to the project', async () => {
  const base = await line('Cimentación', 5_000_00);
  await cost(300_00, base);
  await cost(700_00, null);
  await order(null);
  const { lines, totals } = (await report()).body;
  expect(amounts(lines.at(-1))).toEqual(['Sin partida', 0, 700_00, 1_000_00, -1_700_00, 'over']);
  const { budget_cents, spent_cents, committed_cents, available_cents } = await summary();
  expect(totals).toMatchObject({ budget_cents, spent_cents, committed_cents, available_cents });
});

test('a line shows its latest costs, with what waits for an answer', async () => {
  const base = await line('Cimentación', 95_000_00);
  await cost(17_500_00, base);
  await cost(9_00, null);
  const expense = { type: 'expense', category: 'equipment', description: 'Renta de retroexcavadora', project_id: company.project, budget_category_id: base, subtotal_cents: 24_350_00, tax_cents: 0, total_cents: 24_350_00, payment_method: 'cash' };
  await add('transactions', { ...expense, occurred_on: '2026-01-26', status: 'pending', required_approver: 'admin' });
  await add('transactions', { ...expense, occurred_on: '2026-01-27', status: 'rejected', decision_reason: 'Motivo' });
  const { id, item } = await order(base);
  await receive(id, item, '1');
  const { line: found, latest } = (await report(`?line=${base}`)).body;
  expect(amounts(found)).toEqual(['Cimentación', 95_000_00, 17_600_00, 900_00, 76_500_00, 'on_track']);
  expect(latest.map((one: Record<string, unknown>) => [one.description, one.category, one.occurred_on, one.amount_cents, one.status])).toEqual([
    ['Renta de retroexcavadora', 'equipment', '2026-01-26', 24_350_00, 'pending'], ['Cemento gris', 'materials', '2026-01-20', 100_00, 'approved'], [null, 'labor', '2026-01-17', 17_500_00, 'approved']]);
  // An expense opens its movement; neither the material nor a cost of payroll has one.
  expect(latest.map((one: Record<string, unknown>) => one.transaction_id === null)).toEqual([false, true, true]);
  expect(latest[0].transaction_id).toBe(latest[0].id);
  const paid = await add('transactions', { ...expense, occurred_on: '2026-01-28', status: 'approved' });
  await add('cost_entries', { project_id: company.project, budget_category_id: base, category: 'equipment', occurred_on: '2026-01-28', amount_cents: 24_350_00, source_type: 'transaction', source_id: paid });
  expect((await report(`?line=${base}`)).body.latest[0]).toMatchObject({ transaction_id: paid, status: 'approved' });
  expect((await report('?line=none')).body.latest).toHaveLength(1);
  for (let day = 1; day <= 20; day++) await cost(1_00, base, `2026-02-${String(day).padStart(2, '0')}`);
  const more = (await report(`?line=${base}`)).body.latest;
  expect([more.length, more[0].occurred_on, more.at(-1).status]).toEqual([21, '2026-02-20', 'pending']);
  expect([(await report(`?line=${randomUUID()}`)).status, (await report('?line=x')).status]).toEqual([404, 422]);
});

test('only who sees the costs of the project reads it', async () => {
  await as('accountant', []);
  expect((await report()).status).toBe(200);
  await as('manager');
  expect((await report()).status).toBe(200);
  await as('manager', []);
  expect((await report()).status).toBe(404);
  await as('resident');
  expect((await report()).status).toBe(403);
  const project = company.project;
  company = { ...(await createCompany(db)), project };
  await as('admin', []);
  expect((await report()).status).toBe(404);
});
