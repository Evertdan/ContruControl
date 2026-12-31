import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { GET as READ, PATCH } from '@/app/api/estimates/[id]/route';
import { POST } from '@/app/api/estimates/route';
import { POST as UPLOAD } from '@/app/api/files/route';
import { PATCH as BUDGET } from '@/app/api/projects/[id]/budget-items/[lineId]/route';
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
  // Nothing is uploaded here: the address is only signed.
  for (const [name, value] of Object.entries({ DATABASE_URL: url, STORAGE_ENDPOINT: 'http://storage.test', STORAGE_BUCKET: 'files', STORAGE_ACCESS_KEY: 'key', STORAGE_SECRET_KEY: 'secret' })) vi.stubEnv(name, value);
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

/** The client pays this much of the advance, without VAT. */
async function payAdvance(cents: number, withheld_cents = 0, rate = 0.16) {
  const advance = randomUUID();
  await run(sql`insert into receivables (id, organization_id, created_by, debtor_name, project_id, source_type, description, due_date, subtotal_cents, tax_cents, total_cents) values (${advance}, ${company.id}, 'user', 'Cliente', ${company.project}, 'advance', 'Anticipo', '2026-01-05', 3000000, ${Math.round(3000000 * rate)}, ${Math.round(3000000 * (1 + rate))})`);
  expect((await PAY(send({ id: randomUUID(), amount_cents: Math.round(cents * (1 + rate)) - withheld_cents, withheld_cents, paid_on: '2026-01-06', payment_method: 'transfer' }), at(advance))).status).toBe(201);
}
const edit = (id: string, change: object) => { const { id: _, project_id: __, ...fields } = draft(); return answerOf(PATCH(send({ version: 1, ...fields, ...change }), at(id))); };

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

test('the tax withheld from the advance is returned with it, and nobody owes it', async () => {
  await payAdvance(6_000_00, 75_00);
  const { contract, advance } = await estimable();
  expect(contract).toEqual({ total_cents: 40_000_00, collected_cents: 5_925_00, withheld_cents: 75_00, pending_cents: 34_000_00, estimated_cents: 0 });
  expect(advance).toMatchObject({ collected_cents: 5_925_00, withheld_cents: 75_00, pending_cents: 6_000_00 });
});

test('it shows what is left of each concept, the contract and the advance', async () => {
  await payAdvance(6_000_00);
  const { body } = await create({ amortization_rate: '0' });
  expect(await estimable()).toEqual({
    items: [{ id: walls, name: 'Muros planta baja', unit: 'lote', category: 'Obra negra', quantity: '1', unit_price_cents: 15_000_00, total_price_cents: 15_000_00, estimated_quantity: '0.8', pending_quantity: '0.2', estimated_cents: 12_000_00, pending_cents: 3_000_00 }],
    contract: { total_cents: 40_000_00, collected_cents: 6_000_00, withheld_cents: 0, pending_cents: 34_000_00, estimated_cents: 37_000_00 }, tax_kind: 'general', tax_rate: '0.16', rounding_cents: 0,
    advance: { rate: '0.3', collected_cents: 6_000_00, withheld_cents: 0, amortized_cents: 0, pending_cents: 6_000_00 },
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
  expect(body.items).toEqual([{ budget_item_id: foundation, name: 'Cimentación', unit: 'lote', category: 'Obra negra', quantity: '1', budget_quantity: '1' }, { budget_item_id: walls, name: 'Muros planta baja', unit: 'lote', category: 'Obra negra', quantity: '0.8', budget_quantity: '1' }]);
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

test('an estimate returns the advance at the rate of the contract, before VAT', async () => {
  await payAdvance(16_500_00);
  expect((await create()).body).toMatchObject({ subtotal_cents: 37_000_00, amortization_rate: '0.3', amortization_cents: 11_100_00, tax_cents: 4_144_00, total_cents: 30_044_00 });
  expect((await estimable()).advance).toMatchObject({ amortized_cents: 11_100_00, pending_cents: 5_400_00 });
});

test('it never returns more than what is left of the advance, not even two at the same time', async () => {
  await payAdvance(5_000_00);
  const { body } = await create();
  expect(body).toMatchObject({ amortization_cents: 5_000_00, total_cents: 37_120_00 });
  await run(sql`update estimates set status = 'cancelled' where id = ${body.id}`);
  const both = await Promise.all([create({ items: [part(foundation, '1')] }), create({ items: [part(walls, '1')] })]);
  expect(both.reduce((sum, one) => sum + one.body.amortization_cents, 0)).toBe(5_000_00);
});

test('editing a draft calculates it again without competing with itself', async () => {
  await payAdvance(16_500_00);
  const { body } = await create({ notes: 'Avance de enero' });
  const edited = await edit(body.id, { items: [part(foundation, '1'), part(walls, '1')], amortization_rate: '0.1', due_date: '2026-02-10' });
  // It completes the budget now, so the rate does not limit it.
  expect(edited.body).toMatchObject({ version: 2, notes: 'Avance de enero', due_date: '2026-02-10', subtotal_cents: 40_000_00, amortization_rate: '0.1', amortization_cents: 16_500_00, total_cents: 27_260_00 });
  const late = await edit(body.id, {});
  expect([late.status, late.body.error.code]).toEqual([409, 'VERSION_CONFLICT']);
  expect((await edit(body.id, { version: 2, amortization_rate: '1.1' })).body.error.fields).toHaveProperty('amortization_rate');
  await run(sql`update estimates set status = 'approved' where id = ${body.id}`);
  expect((await edit(body.id, { version: 3 })).body.error.code).toBe('INVALID_TRANSITION');
});

test('the client never owes more than the contract, even if the budget grew', async () => {
  await run(sql`update budget_items set quantity = 2, total_price_cents = 2 * unit_price_cents where id = ${foundation}`);
  expect((await create({ items: [part(foundation, '1'), part(walls, '1')] })).status).toBe(201);
  const over = await create({ items: [part(foundation, '1')] });
  expect([over.status, over.body.error.fields.items]).toEqual([422, 'Con este avance se cobraría más de lo contratado. Baja las cantidades.']);
});

test('editing with the same progress takes the current price of the budget', async () => {
  const { body } = await create({ items: [part(foundation, '1')] });
  await run(sql`update budget_items set unit_price_cents = 2600000, total_price_cents = 2600000 where id = ${foundation}`);
  expect((await edit(body.id, { items: [part(foundation, '1')] })).body).toMatchObject({ subtotal_cents: 26_000_00, items: [{ unit_price_cents: 26_000_00, total_cents: 26_000_00 }] });
});

test('the budget cannot go below what was already estimated', async () => {
  const { body } = await create({ items: [part(walls, '0.8')] });
  const change = (more: object) => answerOf(BUDGET(new Request('https://app.test/', { method: 'PATCH', body: JSON.stringify({ version: 1, budget_category_id: category, name: 'Muros planta baja', unit: 'lote', quantity: '1', unit_cost_cents: 100, unit_price_cents: 15_000_00, ...more }) }), { params: Promise.resolve({ id: company.project, lineId: walls }) }));
  for (const less of [{ quantity: '0.7999' }, { unit_price_cents: 11_999_99 }]) expect((await change(less)).body.error.fields).toHaveProperty('quantity');
  await run(sql`update estimates set status = 'cancelled' where id = ${body.id}`);
  expect((await change({ quantity: '0.5' })).status).toBe(200);
});

test('a resident edits only their own drafts, and keeps the rate that they do not see', async () => {
  const { body: other } = await create();
  await as('resident');
  expect((await edit(other.id, {})).status).toBe(403);
  await run(sql`update estimates set status = 'cancelled' where id = ${other.id}`);
  const { body: own } = await create();
  await run(sql`update estimates set amortization_rate = 0.2 where id = ${own.id}`);
  const edited = await edit(own.id, { version: 2, items: [part(foundation, '0.5')] });
  expect(edited.status).toBe(200);
  expect(JSON.stringify(edited.body)).not.toMatch(/cents|rate/);
  expect(await run(sql`select trim_scale(amortization_rate)::text as rate from estimates where id = ${own.id}`)).toEqual([{ rate: '0.2' }]);
  expect((await edit(own.id, { version: 3, amortization_rate: '0' })).status).toBe(403);
});

test('a draft takes photos of the progress, until it is sent', async () => {
  const { body } = await create();
  const photo = (id: string = randomUUID()) => ({ id, name: 'avance.jpg', type: 'image/jpeg', size: 10, sha256: 'a'.repeat(64), estimate_id: body.id });
  const first = photo();
  expect((await answerOf(UPLOAD(send(first)))).body.status).toBe('pending');
  expect((await answerOf(UPLOAD(send(first)))).body.status).toBe('pending');
  expect((await read(body.id)).body.photos).toMatchObject([{ id: first.id, status: 'pending' }]);
  expect((await UPLOAD(send({ ...photo(), type: 'application/pdf' }))).status).toBe(422);
  await run(sql`update estimates set status = 'sent' where id = ${body.id}`);
  expect((await answerOf(UPLOAD(send(photo())))).body.error.code).toBe('INVALID_TRANSITION');
  // Its answer was lost before sending: asking again still works.
  expect((await UPLOAD(send(first))).status).toBeLessThan(300);
});

test('an exempt project returns its advance without VAT', async () => {
  await run(sql`update projects set tax_kind = 'exempt', tax_rate = 0 where id = ${company.project}`);
  await payAdvance(16_500_00, 0, 0);
  const { body } = await create();
  expect(body).toMatchObject({ tax_kind: 'exempt', subtotal_cents: 37_000_00, amortization_cents: 11_100_00, tax_cents: 0, total_cents: 25_900_00 });
  expect(await estimable()).toMatchObject({ tax_kind: 'exempt', tax_rate: '0' });
});

/** Two halves of a contract of $100,000. */
const halves = async () => {
  await run(sql`update projects set contract_cents = 10000000 where id = ${company.project}`);
  await run(sql`update budget_items set unit_price_cents = 5000000, total_price_cents = 5000000`);
};
const half = (id: string, more = {}) => create({ items: [part(id, '1')], ...more });

test('the advance and two halves add up to the contract with its VAT', async () => {
  await halves();
  await payAdvance(30_000_00);
  const totals = [34_800_00, (await half(foundation)).body.total_cents, (await half(walls)).body.total_cents];
  expect(totals).toEqual([34_800_00, 40_600_00, 40_600_00]);
  expect(totals.reduce((sum, one) => sum + one, 0)).toBe(116_000_00);
});

test('the last one returns all that is pending, whatever its rate, and only what was collected', async () => {
  await halves();
  await payAdvance(20_000_00);
  expect((await half(foundation, { amortization_rate: '0.1' })).body.amortization_cents).toBe(5_000_00);
  const { body } = await half(walls, { amortization_rate: '0' });
  expect(body).toMatchObject({ amortization_cents: 15_000_00, tax_cents: 5_600_00, total_cents: 40_600_00 });
  // The first one is cancelled: what it returned is pending again, and goes to the one that takes its place.
  await run(sql`update estimates set status = 'cancelled' where id <> ${body.id}`);
  expect((await half(foundation)).body.amortization_cents).toBe(5_000_00);
});

test('a budget captured in parts keeps its rate until the contract is reached', async () => {
  await halves();
  await run(sql`update projects set contract_cents = 20000000 where id = ${company.project}`);
  await payAdvance(30_000_00);
  for (const one of [foundation, walls]) expect((await half(one, { amortization_rate: '0.1' })).body).toMatchObject({ amortization_cents: 5_000_00, total_cents: 52_200_00 });
});

test('an advance that nobody paid is not discounted, not even by the last one', async () => {
  await halves();
  await half(foundation);
  expect((await half(walls)).body).toMatchObject({ amortization_cents: 0, total_cents: 58_000_00 });
});
