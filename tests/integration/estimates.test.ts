import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { GET as READ } from '@/app/api/estimates/[id]/route';
import { POST } from '@/app/api/estimates/route';
import { GET as ESTIMABLE } from '@/app/api/projects/[id]/estimable/route';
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
let [foundation, walls, category] = ['', '', ''];
beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  vi.stubEnv('DATABASE_URL', url);
});
beforeEach(async () => {
  company = await createCompany(db);
  [foundation, walls, category] = [randomUUID(), randomUUID(), randomUUID()];
  await run(sql`update projects set contract_cents = 4000000, advance_rate = 0.3 where id = ${company.project}`);
  await run(sql`insert into budget_categories (id, organization_id, created_by, project_id, name) values (${category}, ${company.id}, 'user', ${company.project}, 'Obra negra')`);
  for (const [index, [id, name, price]] of ([[foundation, 'Cimentación', 25_000_00], [walls, 'Muros planta baja', 15_000_00]] as const).entries()) await concept(id, name, '1', price, index);
  await as('manager');
});
afterAll(() => db.$client.end());

const as = async (role: Role, projects = [company.project]) => vi.mocked(currentIdentity).mockResolvedValue(await signIn(company, role, projects));
const run = async (query: ReturnType<typeof sql>) => (await company.run((tx) => tx.execute(query))).rows;
const concept = (id: string, name: string, quantity: string, price: number, position: number) => run(sql`
  insert into budget_items (id, organization_id, created_by, project_id, budget_category_id, name, unit, quantity, unit_cost_cents, unit_price_cents, total_cost_cents, total_price_cents, position)
  values (${id}, ${company.id}, 'user', ${company.project}, ${category}, ${name}, 'lote', ${quantity}::numeric, 100, ${price}, 100, round(${price} * ${quantity}::numeric), ${position})`);
const answerOf = async (response: Promise<Response>) => { const answer = await response; return { status: answer.status, body: await answer.json() }; };
const send = (body: unknown) => new Request('https://app.test/', { method: 'POST', body: JSON.stringify(body) });
const at = (id: string) => ({ params: Promise.resolve({ id }) });
const part = (budget_item_id: string, quantity: string) => ({ budget_item_id, quantity });
const draft = (more = {}) => ({ id: randomUUID(), project_id: company.project, issue_date: '2026-01-22', due_date: '2026-01-29', items: [part(foundation, '1'), part(walls, '0.8')], ...more });
const create = (more = {}) => answerOf(POST(send(draft(more))));
const read = (id: string) => answerOf(READ(new Request('https://app.test/'), at(id)));
const estimable = async (query = '') => (await answerOf(ESTIMABLE(new Request(`https://app.test/${query}`), at(company.project)))).body;

test('a draft takes its concepts from the budget and is saved once', async () => {
  const asked = draft({ notes: 'Avance de enero' });
  const [one, two] = await Promise.all([answerOf(POST(send(asked))), answerOf(POST(send(asked)))]);
  expect([one.status, two.status].sort()).toEqual([200, 201]);
  expect(one.body).toEqual(two.body);
  expect(one.body).toMatchObject({
    status: 'draft', folio: null, notes: 'Avance de enero', subtotal_cents: 37_000_00, tax_cents: 5_920_00, total_cents: 42_920_00,
    items: [{ name: 'Cimentación', category: 'Obra negra', quantity: '1', total_cents: 25_000_00 }, { name: 'Muros planta baja', quantity: '0.8', total_cents: 12_000_00 }],
  });
  expect((await read(asked.id)).body).toEqual(one.body);
  expect((await answerOf(POST(send({ ...asked, items: [part(foundation, '1')] })))).body.error.code).toBe('IDEMPOTENCY_CONFLICT');
});

test('it shows what is left of each concept, the contract and the advance', async () => {
  const advance = randomUUID();
  await run(sql`insert into receivables (id, organization_id, created_by, debtor_name, project_id, source_type, description, due_date, subtotal_cents, tax_cents, total_cents) values (${advance}, ${company.id}, 'user', 'Cliente', ${company.project}, 'advance', 'Anticipo', '2026-01-05', 1200000, 192000, 1392000)`);
  await PAY(send({ id: randomUUID(), amount_cents: 696_000, paid_on: '2026-01-06', payment_method: 'transfer' }), at(advance));
  const { body } = await create();
  expect(await estimable()).toEqual({
    items: [{ id: walls, name: 'Muros planta baja', unit: 'lote', category: 'Obra negra', quantity: '1', unit_price_cents: 15_000_00, total_price_cents: 15_000_00, estimated_quantity: '0.8', pending_quantity: '0.2', estimated_cents: 12_000_00, pending_cents: 3_000_00 }],
    contract: { total_cents: 40_000_00, collected_cents: 6_000_00, pending_cents: 34_000_00 }, tax_rate: '0.16',
    advance: { rate: '0.3', collected_cents: 6_000_00, amortized_cents: 0, pending_cents: 6_000_00 },
  });
  // The draft being edited does not compete with itself, and a cancelled one gives everything back.
  expect((await estimable(`?except=${body.id}`)).items).toHaveLength(2);
  await run(sql`update estimates set status = 'cancelled' where id = ${body.id}`);
  expect((await estimable()).items).toHaveLength(2);
});

test('two estimates at the same time never go over the contract', async () => {
  const answers = await Promise.all([create({ items: [part(foundation, '0.6')] }), create({ items: [part(foundation, '0.6')] })]);
  expect(answers.map(({ status }) => status).sort()).toEqual([201, 422]);
  expect(answers.find(({ status }) => status === 422)!.body.error.fields).toEqual({ 'items.0.quantity': 'Solo quedan 0.4 por estimar.' });
});

test('estimating everything is the contract, also with the rounding of the quote', async () => {
  await run(sql`update projects set contract_cents = 4000007, rounding_cents = 7 where id = ${company.project}`);
  const totals = [];
  for (const items of [[part(walls, '0.3333')], [part(walls, '0.3333'), part(foundation, '1')], [part(walls, '0.3334')]]) totals.push((await create({ items })).body.subtotal_cents);
  expect(totals.reduce((sum, one) => sum + one, 0)).toBe(40_000_07);
  expect((await estimable()).items).toEqual([]);
});

test('a resident captures quantities and never sees an amount', async () => {
  await as('resident');
  const { status, body } = await create();
  expect(status).toBe(201);
  for (const answer of [body, (await read(body.id)).body, await estimable()]) expect(JSON.stringify(answer)).not.toMatch(/cents|rate/);
  expect(body.items).toEqual([{ budget_item_id: foundation, name: 'Cimentación', unit: 'lote', category: 'Obra negra', quantity: '1' }, { budget_item_id: walls, name: 'Muros planta baja', unit: 'lote', category: 'Obra negra', quantity: '0.8' }]);
  await as('resident', []);
  expect([(await create()).status, (await read(body.id)).status]).toEqual([404, 404]);
  await as('accountant');
  expect([(await create()).status, (await read(body.id)).status]).toEqual([403, 200]);
});

test('wrong data is explained and saves nothing', async () => {
  for (const [field, change] of [
    ['items', { items: [] }], ['items', { items: [part(walls, '0.1'), part(walls, '0.1')] }], ['items.0.quantity', { items: [part(walls, '0')] }], ['items.0.budget_item_id', { items: [part(randomUUID(), '1')] }], ['due_date', { due_date: '2026-01-21' }],
  ] as const) expect((await create(change)).body.error.fields).toHaveProperty([field]);
  await run(sql`update projects set status = 'suspended' where id = ${company.project}`);
  expect((await create()).body.error.code).toBe('INVALID_TRANSITION');
  expect(await run(sql`select 1 from estimates`)).toEqual([]);
});
