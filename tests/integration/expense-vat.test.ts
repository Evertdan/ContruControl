import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { POST as EVENT } from '@/app/api/equipment/[id]/events/route';
import { POST as CREATE } from '@/app/api/equipment/route';
import { GET as REPORT } from '@/app/api/projects/[id]/budget-report/route';
import { POST as CANCEL } from '@/app/api/transactions/[id]/cancel/route';
import { POST as DECIDE } from '@/app/api/transactions/[id]/decide/route';
import { POST as REQUEST } from '@/app/api/transactions/[id]/request-correction/route';
import { POST as RESUBMIT } from '@/app/api/transactions/[id]/resubmit/route';
import { GET } from '@/app/api/transactions/[id]/route';
import { POST } from '@/app/api/transactions/route';
import type { Role } from '@/core/shared/permissions';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { currentIdentity } from '@/lib/server/session';
import { createCompany, signIn } from './fixtures';

vi.mock('@/lib/server/session', () => ({ currentIdentity: vi.fn(async () => null) }));

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
let company: Awaited<ReturnType<typeof createCompany>>;
let line: string;
beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  vi.stubEnv('DATABASE_URL', url);
});
beforeEach(async () => {
  company = await createCompany(db);
  line = randomUUID();
  await run(sql`insert into budget_categories (id, organization_id, created_by, project_id, name) values (${line}, ${company.id}, 'user', ${company.project}, 'Cimentación')`);
  await as('admin');
});
afterAll(() => db.$client.end());

const as = async (role: Role) => vi.mocked(currentIdentity).mockResolvedValue(await signIn(company, role, [company.project]));
const run = async (query: ReturnType<typeof sql>) => (await company.run((tx) => tx.execute(query))).rows;
const post = (body: object) => new Request('https://app.test/', { method: 'POST', body: JSON.stringify(body) });
const on = (id: string) => ({ params: Promise.resolve({ id }) });
const paid = (total_cents: number, more = {}) => ({ total_cents, has_invoice: true, payment_method: 'transfer', occurred_on: '2026-01-26', budget_category_id: line, ...more });
const bought = (total_cents: number, more = {}) => ({ ...paid(total_cents), category: 'materials', description: 'Cemento', project_id: company.project, ...more });
const spend = async (total_cents: number, more = {}) => (await POST(post({ id: randomUUID(), type: 'expense', ...bought(total_cents, more) }))).json();
const open = async (id: string) => (await GET(new Request('https://app.test/'), on(id))).json();
const costs = async () => (await run(sql`select amount_cents::int as cents from cost_entries order by amount_cents`)).map(({ cents }) => cents);
const exempt = () => run(sql`update projects set tax_kind = 'exempt', tax_rate = 0 where id = ${company.project}`);
const fill = async (total_cents: number, more = {}) => {
  const machine = { id: randomUUID(), name: 'Retroexcavadora', ownership: 'owned', meter_unit: 'hours', meter_value: '2500', monthly_cost_cents: 40_000_00, monthly_hours: '160', maintenance_interval: '500', fuel_liters_per_hour: '7', fuel_price_cents: 25_00, operator_employee_id: null, project_id: company.project };
  await as('admin');
  expect((await CREATE(post(machine))).status).toBe(201);
  await as('resident');
  expect((await EVENT(post({ id: randomUUID(), type: 'fuel', liters: '20', ...paid(total_cents), payment_method: 'cash', ...more }), on(machine.id))).status).toBe(201);
  await as('admin');
  return (await run(sql`select id, status from transactions`))[0] as { id: string; status: string };
};
/** What the detail and the line of the budget say that a pending expense will cost. */
const foreseen = async (id: string) => {
  const { latest } = await (await REPORT(new Request(`https://app.test/?line=${line}`), on(company.project))).json();
  return [(await open(id)).cost_cents, latest.find((one: { id: string }) => one.id === id).amount_cents];
};

test('the project is charged the subtotal only if its VAT is recovered', async () => {
  await spend(1_160_00);
  expect(await costs()).toEqual([1_000_00]);
  await spend(1_160_00, { has_invoice: false });
  await spend(3_480_00, { payment_method: 'cash' });
  await spend(2_000_00, { payment_method: 'cash' });
  expect(await costs()).toEqual([1_000_00, 1_160_00, 1_724_14, 3_480_00]);
});

test('an exempt project is charged the total, and its expense keeps the VAT apart', async () => {
  await exempt();
  expect(await spend(1_160_00)).toMatchObject({ subtotal_cents: 1_000_00, tax_cents: 160_00 });
  expect(await costs()).toEqual([1_160_00]);
});

test('fuel of a machine never recovers its VAT in cash, and it does with a card', async () => {
  await fill(580_00);
  expect(await costs()).toEqual([580_00]);
  await fill(580_00, { payment_method: 'debit_card' });
  expect(await costs()).toEqual([500_00, 580_00]);
});

test('what waits for approval says the cost that approving it charges', async () => {
  await run(sql`update organizations set auto_approve_limit_cents = 0 where id = ${company.id}`);
  const fuel = await fill(580_00);
  expect(fuel.status).toBe('pending');
  await as('resident');
  const [transfer, cash] = [await spend(1_160_00), await spend(3_480_00, { payment_method: 'cash' })];
  expect(await open(cash.id)).not.toHaveProperty('cost_cents');
  await as('admin');
  for (const [id, cents] of [[fuel.id, 580_00], [transfer.id, 1_000_00], [cash.id, 3_480_00]] as const) {
    expect(await foreseen(id)).toEqual([cents, cents]);
    const before = (await open(id)).budget_line.spent_cents;
    expect((await DECIDE(post({ version: 1, decision: 'approved' }), on(id))).status).toBe(200);
    expect((await open(id)).budget_line.spent_cents - before).toBe(cents);
  }
});

test('the copy that corrects a load of fuel is still fuel', async () => {
  let { id } = await fill(580_00);
  // The second time, the copy of a copy.
  for (const time of [1, 2]) {
    const { version } = await open(id);
    ({ id } = await (await REQUEST(post({ version, wrong: 'amount' }), on(id))).json());
    expect((await RESUBMIT(post({ version: 1, ...bought(696_00, { payment_method: 'cash' }) }), on(id))).status).toBe(200);
    expect(await foreseen(id), `copy ${time}`).toEqual([696_00, 696_00]);
    expect((await DECIDE(post({ version: 2, decision: 'approved' }), on(id))).status).toBe(200);
  }
  expect(await costs()).toEqual([-696_00, -580_00, 580_00, 696_00, 696_00]);
});

test('cancelling returns exactly what was charged, also before this rule', async () => {
  const cancel = async (id: string) => expect((await CANCEL(post({ version: 1, reason: 'Se registró dos veces' }), on(id))).status).toBe(200);
  await cancel((await spend(3_480_00, { payment_method: 'cash' })).id);
  expect(await costs()).toEqual([-3_480_00, 3_480_00]);
  // One that was charged without its VAT, although it was paid in cash.
  const id = randomUUID();
  await run(sql`insert into transactions (id, organization_id, created_by, project_id, type, category, description, occurred_on, subtotal_cents, tax_cents, total_cents, payment_method, has_invoice, status)
    values (${id}, ${company.id}, 'user', ${company.project}, 'expense', 'materials', 'Cemento', '2026-01-18', 400000, 64000, 464000, 'cash', true, 'approved')`);
  await run(sql`insert into cost_entries (id, organization_id, created_by, project_id, category, occurred_on, amount_cents, source_type, source_id)
    values (${randomUUID()}, ${company.id}, 'user', ${company.project}, 'materials', '2026-01-18', 400000, 'transaction', ${id})`);
  await cancel(id);
  expect(await costs()).toEqual([-4_000_00, -3_480_00, 3_480_00, 4_000_00]);
});

test('fuel that was not loaded in a machine never recovers its VAT in cash, nor does what corrects it', async () => {
  const fuel = { category: 'fuel', description: 'Gasolina de la camioneta' };
  await spend(580_00, { ...fuel, payment_method: 'debit_card' });
  expect(await costs()).toEqual([500_00]);
  let { id } = await spend(580_00, { ...fuel, payment_method: 'cash' });
  expect(await costs()).toEqual([500_00, 580_00]);
  // It is its category that says it: with another one, it is any expense.
  for (const [category, cents] of [['fuel', 580_00], ['transport', 500_00]] as const) {
    ({ id } = await (await REQUEST(post({ version: (await open(id)).version, wrong: 'amount' }), on(id))).json());
    expect((await RESUBMIT(post({ version: 1, ...bought(580_00, { ...fuel, category, payment_method: 'cash' }) }), on(id))).status).toBe(200);
    expect(await foreseen(id), category).toEqual([cents, cents]);
    const before = (await costs()).reduce<number>((sum, one) => sum + Number(one), 0);
    expect((await DECIDE(post({ version: 2, decision: 'approved' }), on(id))).status).toBe(200);
    expect((await costs()).reduce<number>((sum, one) => sum + Number(one), 0) - before, category).toBe(cents);
  }
});
