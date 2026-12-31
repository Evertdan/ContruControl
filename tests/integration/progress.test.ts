import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { POST as INCOME } from '@/app/api/transactions/route';
import { GET as DASHBOARD } from '@/app/api/dashboard/route';
import { GET as SUMMARY } from '@/app/api/projects/[id]/summary/route';
import { GET as LIST } from '@/app/api/projects/route';
import { GET as SEARCH } from '@/app/api/search/route';
import { POST as PAY } from '@/app/api/receivables/[id]/payments/route';
import type { Role } from '@/core/shared/permissions';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { currentIdentity } from '@/lib/server/session';
import { createCompany, signIn } from './fixtures';

vi.mock('@/lib/server/session', () => ({ currentIdentity: vi.fn(async () => null) }));

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
let company: Awaited<ReturnType<typeof createCompany>>;
let [walls, slab] = ['', ''];
beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  vi.stubEnv('DATABASE_URL', url);
});
beforeEach(async () => {
  company = await createCompany(db);
  [walls, slab] = [randomUUID(), randomUUID()];
  await run(sql`update projects set contract_cents = 1000000 where id = ${company.project}`);
  await as('admin');
});
afterAll(() => db.$client.end());

const as = async (role: Role) => vi.mocked(currentIdentity).mockResolvedValue(await signIn(company, role, [company.project]));
const run = async (query: ReturnType<typeof sql>) => (await company.run((tx) => tx.execute(query))).rows;
async function budget() {
  const category = randomUUID();
  await run(sql`insert into budget_categories (id, organization_id, created_by, project_id, name) values (${category}, ${company.id}, 'user', ${company.project}, 'Obra negra')`);
  for (const [id, quantity, price] of [[walls, 100, 5000], [slab, 50, 10000]] as const) await run(sql`insert into budget_items (id, organization_id, created_by, project_id, budget_category_id, name, unit, quantity, unit_cost_cents, unit_price_cents, total_cost_cents, total_price_cents) values (${id}, ${company.id}, 'user', ${company.project}, ${category}, ${id}, 'm²', ${quantity}, 100, ${price}, 100, ${quantity * price})`);
}
async function estimate(status: string, item: string, quantity: number, price: number) {
  const id = randomUUID();
  const cents = quantity * price;
  await run(sql`insert into estimates (id, organization_id, created_by, project_id, issue_date, due_date, subtotal_cents, tax_cents, total_cents, amortization_cents, amortization_rate, tax_rate) values (${id}, ${company.id}, 'user', ${company.project}, '2026-01-20', '2026-01-27', ${cents}, 0, ${cents}, 0, 0, 0)`);
  await run(sql`insert into estimate_items (id, organization_id, created_by, estimate_id, budget_item_id, quantity, unit_price_cents, total_cents) values (${randomUUID()}, ${company.id}, 'user', ${id}, ${item}, ${quantity}, ${price}, ${cents})`);
  await run(sql`update estimates set status = ${status} where id = ${id}`);
}
const collected = (category: string, cents: number, status = 'approved') => run(sql`
  insert into transactions (id, organization_id, created_by, type, folio, project_id, category, description, occurred_on, subtotal_cents, tax_cents, total_cents, payment_method, has_invoice, status, decision_reason)
  values (${randomUUID()}, ${company.id}, 'user', 'income', ${randomUUID()}, ${company.project}, ${category}, 'Cobro', '2026-01-21', ${cents}, 0, ${cents}, 'transfer', false, ${status}, ${status === 'cancelled' ? 'Se capturó dos veces' : null})`);
/** The three places give the same two numbers, and the search the first one. */
async function progress() {
  const summary = await (await SUMMARY(new Request('https://app.test/'), { params: Promise.resolve({ id: company.project }) })).json();
  const listed = (await (await LIST(new Request('https://app.test/'))).json()).data[0];
  const start = (await (await DASHBOARD(new Request('https://app.test/'))).json()).projects.latest[0].money;
  const both = [summary, listed, start].map((one) => [one.physical_progress, one.financial_progress, one.is_out_of_step]);
  expect(both).toEqual([both[0], both[0], both[0]]);
  expect((await (await SEARCH(new Request('https://app.test/?q=prueba'))).json()).projects.data[0].physical_progress).toBe(both[0]![0]);
  return both[0];
}

test('the physical one counts what the client approved, and the financial one what was collected without VAT', async () => {
  await budget();
  expect(await progress()).toEqual(['0', '0', false]);
  await estimate('approved', walls, 40, 5000);
  await estimate('paid', slab, 10, 10000);
  for (const status of ['draft', 'sent', 'rejected', 'cancelled']) await estimate(status, walls, 10, 5000);
  await collected('advance', 300_000);
  await collected('estimate', 200_000);
  await collected('settlement', 100_000, 'cancelled');
  await collected('other', 100_000);
  expect(await progress()).toEqual(['0.3', '0.5', true]);
});

test('a contract settled with a withholding is whole, and not out of step because of it', async () => {
  await budget();
  await estimate('approved', walls, 100, 5000);
  await estimate('approved', slab, 50, 10000);
  await run(sql`update organizations set progress_gap_alert = 0.01 where id = ${company.id}`);
  const id = randomUUID();
  await run(sql`insert into receivables (id, organization_id, created_by, debtor_name, project_id, source_type, description, due_date, subtotal_cents, tax_cents, total_cents) values (${id}, ${company.id}, 'user', 'Cliente', ${company.project}, 'advance', 'Anticipo', '2026-01-05', 1000000, 160000, 1160000)`);
  expect((await PAY(new Request('https://app.test/', { method: 'POST', body: JSON.stringify({ id: randomUUID(), amount_cents: 11_475_00, withheld_cents: 125_00, paid_on: '2026-01-21', payment_method: 'transfer' }) }), { params: Promise.resolve({ id }) })).status).toBe(201);
  expect(await progress()).toEqual(['1', '1', false]);
});

test('without a budget there is nothing to compare, and it is not zero', async () => {
  await collected('advance', 500_000);
  expect(await progress()).toEqual([null, '0.5', false]);
});

test('a resident does not get them', async () => {
  await budget();
  await as('resident');
  const answers = [await SUMMARY(new Request('https://app.test/'), { params: Promise.resolve({ id: company.project }) }), await LIST(new Request('https://app.test/')), await DASHBOARD(new Request('https://app.test/'))];
  for (const answer of answers) expect(await answer.text()).not.toContain('_progress');
});

test('an advance that is owed is collected in its account, not written again as another income', async () => {
  const income = async (category: string) => (await INCOME(new Request('https://app.test/', { method: 'POST', body: JSON.stringify({ id: randomUUID(), type: 'income', project_id: company.project, category, description: 'Pago del cliente', occurred_on: '2026-01-21', total_cents: 100_00, payment_method: 'cash', has_invoice: false }) }))).status;
  await run(sql`insert into receivables (id, organization_id, created_by, debtor_name, project_id, source_type, description, due_date, subtotal_cents, total_cents) values (${randomUUID()}, ${company.id}, 'user', 'Cliente', ${company.project}, 'advance', 'Anticipo', '2026-01-05', 100000, 100000)`);
  expect([await income('advance'), await income('settlement')]).toEqual([422, 201]);
  await run(sql`update receivables set status = 'paid', paid_cents = total_cents`);
  expect(await income('advance')).toBe(201);
  // An estimate opens its account when it is approved, also one that is still a draft or was rejected.
  await budget();
  expect(await income('estimate')).toBe(201);
  for (const status of ['draft', 'sent', 'rejected']) {
    await estimate(status, walls, 1, 5000);
    expect([await income('estimate'), await income('settlement')], status).toEqual([422, 201]);
    await run(sql`update estimates set status = 'cancelled', status_reason = 'Otra'`);
    expect(await income('estimate'), `without the ${status} one`).toBe(201);
  }
});

test('it is out of step above the limit of the company, in both directions and only while it is active', async () => {
  const told = async (role: Role) => {
    await as(role);
    return (await (await DASHBOARD(new Request('https://app.test/'))).json()).attention.items.filter(({ kind }: { kind: string }) => kind === 'progress');
  };
  await budget();
  await collected('advance', 100_000);
  expect(await progress()).toEqual(['0', '0.1', false]); // exactly the limit
  await collected('advance', 10_000);
  expect(await progress()).toEqual(['0', '0.11', true]);
  for (const role of ['admin', 'manager'] as const) expect(await told(role)).toMatchObject([{ severity: 'warning', id: company.project, title: 'Ejecutado 0% · Cobrado 11%' }]);
  for (const role of ['resident', 'accountant'] as const) expect(await told(role)).toEqual([]);
  await as('admin');
  await run(sql`update organizations set progress_gap_alert = 0.2 where id = ${company.id}`);
  expect((await progress())![2]).toBe(false);
  await estimate('approved', walls, 80, 5000);
  expect(await progress()).toEqual(['0.4', '0.11', true]);
  await run(sql`update projects set status = 'suspended', status_reason = 'Lluvia' where id = ${company.project}`);
  const listed = (await (await LIST(new Request('https://app.test/'))).json()).data[0];
  expect(listed.is_out_of_step).toBe(false);
});
