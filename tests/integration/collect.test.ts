import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { POST } from '@/app/api/receivables/[id]/payments/route';
import { POST as CANCEL_MOVEMENT } from '@/app/api/transactions/[id]/cancel/route';
import { POST as SPEND } from '@/app/api/transactions/route';
import type { Role } from '@/core/shared/permissions';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { collectedAdvance } from '@/db/receivables';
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
  await as('accountant');
});
afterAll(() => db.$client.end());

const as = async (role: Role, projects: string[] = []) => vi.mocked(currentIdentity).mockResolvedValue(await signIn(company, role, projects));
const run = async (query: ReturnType<typeof sql>) => (await company.run((tx) => tx.execute(query))).rows;
const send = (body: unknown) => new Request('https://app.test/', { method: 'POST', body: JSON.stringify(body) });
const at = (id: string) => ({ params: Promise.resolve({ id }) });
const answerOf = async (response: Promise<Response>) => { const answer = await response; return { status: answer.status, body: await answer.json() }; };
const payment = (more = {}) => ({ id: randomUUID(), amount_cents: 100_00, paid_on: '2026-01-20', payment_method: 'transfer', ...more });
const pay = (id: string, more = {}) => answerOf(POST(send(payment(more)), at(id)));
const owe = async ({ subtotal = 265_625_00, tax = 42_500_00, project = company.project as string | null, type = 'advance' } = {}) => {
  const id = randomUUID();
  await run(sql`insert into receivables (id, organization_id, created_by, debtor_name, project_id, source_type, description, due_date, subtotal_cents, tax_cents, total_cents)
    values (${id}, ${company.id}, 'user', 'Familia García', ${project}, ${type}, 'Anticipo de Casa', '2026-01-05', ${subtotal}, ${tax}, ${subtotal + tax})`);
  return id;
};
const incomes = () => run(sql`select project_id, category, description, occurred_on::text as day, subtotal_cents::int as subtotal, tax_cents::int as tax, total_cents::int as total, payment_method, status, source_type from transactions where type = 'income' order by folio`);

test('paying the advance registers one income and settles the account', async () => {
  const id = await owe();
  const asked = payment({ amount_cents: 308_125_00 });
  const [one, two] = await Promise.all([answerOf(POST(send(asked), at(id))), answerOf(POST(send(asked), at(id)))]);
  expect([one.status, two.status].sort()).toEqual([200, 201]);
  expect(one.body).toEqual(two.body);
  expect(one.body).toMatchObject({ payment: { subtotal_cents: 265_625_00, tax_cents: 42_500_00 }, receivable: { id, status: 'paid', paid_cents: 308_125_00, pending_cents: 0 } });
  expect(await incomes()).toEqual([{ project_id: company.project, category: 'advance', description: 'Cobro: Anticipo de Casa', day: '2026-01-20', subtotal: 265_625_00, tax: 42_500_00, total: 308_125_00, payment_method: 'transfer', status: 'approved', source_type: 'receivable_payment' }]);
  expect((await answerOf(POST(send({ ...asked, payment_method: 'cash' }), at(id)))).body.error.code).toBe('IDEMPOTENCY_CONFLICT');
  expect((await pay(id)).body.error.code).toBe('INVALID_TRANSITION');
  expect(await company.run((tx) => collectedAdvance(tx, company.project))).toBe(265_625_00n);
  // Its movement is only cancelled together with the payment.
  const [movement] = await run(sql`select id from transactions`);
  expect((await answerOf(CANCEL_MOVEMENT(send({ version: 1, reason: 'Error de captura' }), at(movement!.id as string)))).body.error.code).toBe('INVALID_TRANSITION');
});

test('each kind of account brings its kind of income', async () => {
  await run(sql`insert into receivables (id, organization_id, created_by, debtor_name, project_id, source_type, source_id, description, due_date, subtotal_cents, total_cents)
    select gen_random_uuid(), ${company.id}, 'user', 'Cliente', ${company.project}, type, gen_random_uuid(), type, '2026-01-05', 100, 100 from unnest(array['estimate', 'asset_rental', 'other']) as type`);
  for (const { id } of await run(sql`select id from receivables`)) await pay(id as string, { amount_cents: 100 });
  expect((await incomes()).map(({ description, category }) => [description, category]).sort()).toEqual([['Cobro: asset_rental', 'rental'], ['Cobro: estimate', 'estimate'], ['Cobro: other', 'other']]);
});

test('three parts add up to the exact subtotal and tax', async () => {
  const id = await owe({ subtotal: 100_00, tax: 16_00 });
  const states = [];
  for (const amount_cents of [38_67, 38_67, 38_66]) states.push((await pay(id, { amount_cents })).body.receivable.status);
  expect(states).toEqual(['partial', 'partial', 'paid']);
  expect(await run(sql`select sum(subtotal_cents)::int as subtotal, sum(tax_cents)::int as tax from receivable_payments`)).toEqual([{ subtotal: 100_00, tax: 16_00 }]);
});

test('what was received and withheld never go over the balance, and add up to the exact subtotal and tax', async () => {
  const id = await owe({ subtotal: 10_000_00, tax: 1_600_00 });
  for (const [amount_cents, withheld_cents] of [[11_475_00, 125_01], [100, -1], [100, 1.5], [1_00, 11_000_00]]) expect((await pay(id, { amount_cents, withheld_cents })).body.error.fields).toHaveProperty('withheld_cents');
  expect(await incomes()).toEqual([]);
  const part = payment({ amount_cents: 5_000_00, withheld_cents: 60_00 });
  expect((await answerOf(POST(send(part), at(id)))).body.receivable).toMatchObject({ status: 'partial', pending_cents: 6_540_00 });
  expect((await answerOf(POST(send(part), at(id)))).status).toBe(200);
  expect((await answerOf(POST(send({ ...part, withheld_cents: 61_00 }), at(id)))).body.error.code).toBe('IDEMPOTENCY_CONFLICT');
  expect((await pay(id, { amount_cents: 6_475_00, withheld_cents: 65_00 })).body.receivable).toMatchObject({ status: 'paid', withheld_cents: 125_00 });
  expect(await run(sql`select sum(subtotal_cents)::int as subtotal, sum(tax_cents)::int as tax from transactions`)).toEqual([{ subtotal: 9_875_00, tax: 1_600_00 }]);
  // The client gave the whole advance, so all of it is returned in the estimates.
  expect(await company.run((tx) => collectedAdvance(tx, company.project))).toBe(10_000_00n);
});

test('two payments at the same time never go over the balance', async () => {
  const id = await owe({ subtotal: 100_00, tax: 0 });
  const answers = await Promise.all([pay(id, { amount_cents: 60_00 }), pay(id, { amount_cents: 60_00 })]);
  expect(answers.map(({ status }) => status).sort()).toEqual([201, 422]);
  expect(await incomes()).toHaveLength(1);
});

test('two withholdings at the same time never go over the balance, even if the money alone fits', async () => {
  const id = await owe({ subtotal: 10_000_00, tax: 1_600_00 });
  const answers = await Promise.all([1, 2].map(() => pay(id, { amount_cents: 5_800_00, withheld_cents: 75_00 })));
  expect(answers.map(({ status }) => status).sort()).toEqual([201, 422]);
  expect(await run(sql`select paid_cents::int as paid, withheld_cents::int as withheld from receivables`)).toEqual([{ paid: 5_875_00, withheld: 75_00 }]);
});

test('collecting while the expenses of the project are saved stops neither', async () => {
  const ids = [await owe(), await owe(), await owe()];
  const expense = () => answerOf(SPEND(send({ id: randomUUID(), type: 'expense', total_cents: 100, has_invoice: false, category: 'materials', payment_method: 'cash', description: 'Clavos', occurred_on: '2026-01-18', project_id: company.project })));
  const answers = await Promise.all([...ids.map((id) => pay(id)), ...Array.from({ length: 6 }, expense)]);
  expect(answers.map(({ status }) => status)).toEqual(Array(9).fill(201));
});

test('wrong data is explained and saves nothing', async () => {
  const id = await owe();
  for (const [field, value] of [['amount_cents', 0], ['amount_cents', 308_125_01], ['paid_on', '2999-01-01'], ['payment_method', 'gold']] as const) {
    expect((await pay(id, { [field]: value })).body.error.fields).toHaveProperty(field);
  }
  await run(sql`update receivables set status = 'cancelled' where id = ${id}`);
  expect((await pay(id)).body.error.code).toBe('INVALID_TRANSITION');
  expect([await incomes(), await run(sql`select 1 from receivable_payments`)]).toEqual([[], []]);
});

test('a manager collects only for their projects, and a resident never', async () => {
  const [mine, general] = [await owe(), await owe({ project: null, type: 'other' })];
  await as('manager', []);
  expect((await pay(mine)).status).toBe(404);
  await as('manager', [company.project]);
  expect([(await pay(mine)).status, (await pay(general)).status, (await pay('nada')).status]).toEqual([201, 404, 404]);
  await as('resident', [company.project]);
  expect((await pay(mine)).status).toBe(403);
  await as('admin');
  expect((await pay(general)).status).toBe(201);
});
