import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import * as one from '@/app/api/transactions/[id]/route';
import { GET, POST } from '@/app/api/transactions/route';
import type { Role } from '@/core/shared/permissions';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { setProjectStatus } from '@/db/projects';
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
  await as('resident');
});
afterAll(() => db.$client.end());

const as = async (role: Role, projects = [company.project]) => {
  const session = await signIn(company, role, projects);
  vi.mocked(currentIdentity).mockResolvedValue(session);
  return session;
};
const run = (query: ReturnType<typeof sql>) => company.run((tx) => tx.execute(query)).then(({ rows }) => rows);
const read = async (answer: Response) => ({ status: answer.status, body: await answer.json() });
const expense = (changes = {}) => ({
  id: randomUUID(), type: 'expense', total_cents: 9_250_00, has_invoice: false, category: 'materials', payment_method: 'cash', description: 'Cemento, 50 bultos', occurred_on: '2026-01-18', project_id: company.project, ...changes,
});
const save = async (body: object) => read(await POST(new Request('https://app.test/', { method: 'POST', body: JSON.stringify(body) })));
const list = async (query = '') => (await read(await GET(new Request(`https://app.test/${query}`)))).body;
const open = async (id: string) => read(await one.GET(new Request('https://app.test/'), { params: Promise.resolve({ id }) }));
const addCategory = async (project = company.project) => {
  const id = randomUUID();
  await run(sql`insert into budget_categories (id, organization_id, created_by, project_id, name) values (${id}, ${company.id}, 'user', ${project}, 'Cimentación')`);
  return id;
};
const addProject = async () => {
  const id = randomUUID();
  await run(sql`insert into projects (id, organization_id, created_by, client_id, name, location, contract_cents, tax_rate, start_date, execution_days) select ${id}, organization_id, 'user', client_id, 'Otra', 'Puebla', 100, 0.16, '2026-01-05', 30 from projects where id = ${company.project}`);
  return id;
};

test('the server splits the VAT of an invoice, and an expense without one has none', async () => {
  const invoice = await save(expense({ has_invoice: true }));
  expect(invoice).toMatchObject({ status: 201, body: { total_cents: 925_000, subtotal_cents: 797_414, tax_cents: 127_586, folio: expect.stringMatching(/^TRX-\d{4}-000001$/) } });
  expect((await save(expense())).body).toMatchObject({ subtotal_cents: 925_000, tax_cents: 0 });
  expect((await save(expense({ has_invoice: true, tax_cents: 100_000 }))).body).toMatchObject({ subtotal_cents: 825_000, tax_cents: 100_000 });
  // The VAT of an invoice is rounded line by line, so it may pass by some cents, never by more.
  expect((await save(expense({ has_invoice: true, tax_cents: 127_600 }))).status).toBe(201);
  for (const wrong of [{ has_invoice: true, tax_cents: 925_000 }, { has_invoice: true, tax_cents: 924_999 }, { has_invoice: true, tax_cents: 127_700 }, { tax_cents: 1 }]) expect((await save(expense(wrong))).body.error.fields).toHaveProperty('tax_cents');
});

test('the limits count what the same person spent that day in that project', async () => {
  const saved = async (total: number, changes = {}) => { const { body } = await save(expense({ total_cents: total, ...changes })); return [body.status, body.required_approver]; };
  expect(await saved(2_000_00)).toEqual(['approved', null]);
  expect(await saved(1)).toEqual(['pending', 'manager']);
  expect(await saved(2_001_00, { occurred_on: '2026-01-19' })).toEqual(['pending', 'manager']);
  expect(await saved(20_001_00, { occurred_on: '2026-01-20' })).toEqual(['pending', 'admin']);
  await run(sql`update transactions set status = 'rejected', decision_reason = 'Repetido' where occurred_on = '2026-01-20'`);
  // The ones of other dates were captured another day.
  await daysAgo(1);
  expect(await saved(2_000_00, { occurred_on: '2026-01-20' })).toEqual(['approved', null]);
  await run(sql`update transactions set status = 'cancelled', decision_reason = 'Repetido' where occurred_on = '2026-01-20'`);
  expect(await saved(2_000_00, { occurred_on: '2026-01-20' })).toEqual(['approved', null]);
  await as('manager');
  expect(await saved(2_000_00)).toEqual(['approved', null]);
  expect(await saved(2_001_00)).toEqual(['pending', 'admin']);
  await as('admin');
  expect(await saved(50_000_00)).toEqual(['approved', null]);
});

/** The server saved these days ago, so they only count for the date that they have. */
const daysAgo = (days: number, id?: string) => run(sql`update transactions set created_at = created_at - ${days}::int * interval '1 day' ${id ? sql`where id = ${id}` : sql``}`);
const answerOf = async (total_cents: number, changes = {}) => { const { body } = await save(expense({ total_cents, ...changes })); return [body.status, body.required_approver]; };

test('five expenses captured today with five dates add up, also without a project', async () => {
  const five = async (changes = {}) => { const all = []; for (const day of [11, 12, 13, 14, 15]) all.push(await answerOf(2_000_00, { occurred_on: `2026-01-${day}`, ...changes })); return all; };
  const waits = (who: string) => [['approved', null], ...Array(4).fill(['pending', who])];
  expect(await five()).toEqual(waits('manager'));
  // The limit of the manager uses the same sum: 10,000 before this one.
  expect(await answerOf(10_000_00, { occurred_on: '2026-01-16' })).toEqual(['pending', 'manager']);
  expect(await answerOf(1, { occurred_on: '2026-01-17' })).toEqual(['pending', 'admin']);
  // Another project and another person have their own sum.
  const other = await addProject();
  await as('resident', [company.project, other]);
  expect(await answerOf(2_000_00)).toEqual(['approved', null]);
  expect(await answerOf(2_000_00, { project_id: other })).toEqual(['approved', null]);
  await as('accountant');
  expect(await five({ project_id: null })).toEqual(waits('admin'));
});

test('each expense counts once, for its date or for the day it was captured', async () => {
  // With the same date, captured days ago.
  await answerOf(700_00);
  await daysAgo(3);
  // With the same date, captured today; and with another date, captured today.
  await answerOf(500_00);
  await answerOf(300_00, { occurred_on: '2026-01-11' });
  expect(await answerOf(500_00)).toEqual(['approved', null]);
  expect(await answerOf(1)).toEqual(['pending', 'manager']);
  // With another date and captured another day, none of them counts.
  await daysAgo(1);
  expect(await answerOf(2_000_00, { occurred_on: '2026-01-12' })).toEqual(['approved', null]);
});

test('what was refused or cancelled, and what pays an account, does not count for the day it was captured', async () => {
  for (const change of [sql`status = 'rejected', decision_reason = 'Repetido'`, sql`status = 'cancelled', decision_reason = 'Repetido'`, sql`source_type = 'payable_payment', source_id = gen_random_uuid()`]) {
    expect(await answerOf(2_000_00, { occurred_on: '2026-01-11' })).toEqual(['approved', null]);
    await run(sql`update transactions set ${change} where source_type = 'direct' and status = 'approved'`);
  }
  expect(await answerOf(2_000_00)).toEqual(['approved', null]);
});

test('the day of the capture starts at midnight in the zone of the company', async () => {
  // It is never midnight there and in the server at the same time.
  await run(sql`update organizations set timezone = 'Pacific/Kiritimati' where id = ${company.id}`);
  const midnight = sql`date_trunc('day', now() at time zone 'Pacific/Kiritimati') at time zone 'Pacific/Kiritimati'`;
  await answerOf(1_500_00, { occurred_on: '2026-01-11' });
  await run(sql`update transactions set created_at = ${midnight} - interval '1 second'`);
  expect(await answerOf(1_500_00, { occurred_on: '2026-01-12' })).toEqual(['approved', null]);
  await run(sql`update transactions set created_at = ${midnight} where occurred_on = '2026-01-12'`);
  expect(await answerOf(1_500_00, { occurred_on: '2026-01-13' })).toEqual(['pending', 'manager']);
});

test('two at the same time with different dates are not both under the limit', async () => {
  const both = (changes = {}) => Promise.all(['2026-01-11', '2026-01-12'].map((occurred_on) => answerOf(1_500_00, { occurred_on, ...changes })));
  expect((await both()).map(([status]) => status).sort()).toEqual(['approved', 'pending']);
  await as('accountant');
  expect((await both({ project_id: null })).map(([status]) => status).sort()).toEqual(['approved', 'pending']);
});

test('two expenses at the same time are not both under the limit', async () => {
  const answers = await Promise.all([save(expense({ total_cents: 1_500_00 })), save(expense({ total_cents: 1_500_00 }))]);
  expect(answers.map(({ body }) => body.status).sort()).toEqual(['approved', 'pending']);
  await as('accountant');
  const office = await Promise.all([1, 2].map(() => save(expense({ total_cents: 1_500_00, project_id: null }))));
  expect(office.map(({ body }) => body.required_approver).sort()).toEqual(['admin', null]);
});

test('only an approved expense costs the project, once and without the VAT that is recovered', async () => {
  const budget_category_id = await addCategory();
  const small = expense({ total_cents: 1_160_00, has_invoice: true, budget_category_id });
  expect([(await save(small)).status, (await save(small)).status]).toEqual([201, 200]);
  await save(expense());
  await as('admin');
  await save(expense({ project_id: null }));
  expect(await run(sql`select amount_cents::int as amount, budget_category_id, category, occurred_on::text as day, source_id from cost_entries`)).toEqual([{ amount: 1_000_00, budget_category_id, category: 'materials', day: '2026-01-18', source_id: small.id }]);
  expect(await run(sql`select summary, project_id from audit_log where entity_id = ${small.id}`)).toEqual([{ summary: expect.stringMatching(/^Registró el gasto TRX-.*: Cemento, 50 bultos\.$/), project_id: company.project }]);
});

test('the same capture answers what was saved, and other data or another person does not', async () => {
  const body = expense({ total_cents: 100, has_invoice: true });
  const first = await save(body);
  await run(sql`update organizations set tax_rate = 0.08, auto_approve_limit_cents = 0 where id = ${company.id}`);
  expect(await save(body)).toEqual({ status: 200, body: first.body });
  expect((await save({ ...body, total_cents: 200 })).body.error.code).toBe('IDEMPOTENCY_CONFLICT');
  await as('resident');
  expect((await save(body)).body.error.code).toBe('IDEMPOTENCY_CONFLICT');
  expect(await run(sql`select last_value::int as folios from folio_counters`)).toEqual([{ folios: 1 }]);
});

test('it says what to correct', async () => {
  const other = await addCategory(await addProject());
  const wrong: [string, object][] = [
    ['total_cents', { total_cents: 0 }], ['description', { description: 'ab' }], ['category', { category: 'comida' }], ['payment_method', { payment_method: 'vale' }],
    ['occurred_on', { occurred_on: '2999-01-01' }], ['budget_category_id', { budget_category_id: other }], ['project_id', { project_id: null }],
  ];
  for (const [field, change] of wrong) {
    const { status, body } = await save(expense(change));
    expect([status, Object.keys(body.error.fields)]).toEqual([422, [field]]);
  }
});

test('nobody charges a project that is not theirs', async () => {
  const other = await addProject();
  for (const role of ['resident', 'manager'] as const) {
    await as(role);
    expect((await save(expense({ project_id: other, total_cents: 100 }))).status).toBe(404);
  }
  vi.mocked(currentIdentity).mockResolvedValue(null);
  expect((await save(expense())).status).toBe(401);
  expect(await run(sql`select id from transactions union all select id from cost_entries`)).toEqual([]);
});

test('today belongs to the company, not to the server', async () => {
  const [day] = await run(sql`select (now() at time zone 'Pacific/Kiritimati')::date::text as there, (now() at time zone 'Pacific/Pago_Pago')::date::text as here`) as { there: string; here: string }[];
  await run(sql`update organizations set timezone = 'Pacific/Pago_Pago' where id = ${company.id}`);
  expect([(await save(expense({ occurred_on: day!.here }))).status, (await save(expense({ occurred_on: day!.there }))).status]).toEqual([201, 422]);
});

test('a stopped project accepts expenses up to the day it stopped', async () => {
  await run(sql`update projects set status = 'suspended', status_reason = 'Lluvia', status_changed_at = '2026-01-20T18:00:00Z' where id = ${company.project}`);
  expect((await save(expense({ occurred_on: '2026-01-20' }))).status).toBe(201);
  expect(await save(expense({ occurred_on: '2026-01-21' }))).toMatchObject({ status: 409, body: { error: { code: 'INVALID_TRANSITION' } } });
});

test('cancelling a project that was already stopped does not move the day it stopped', async () => {
  await run(sql`update projects set status = 'suspended', status_reason = 'Lluvia', status_changed_at = '2026-01-20T18:00:00Z' where id = ${company.project}`);
  await company.run((tx) => setProjectStatus(tx, company.project, 'cancelled', 'El cliente se fue'));
  expect((await save(expense({ occurred_on: '2026-01-20' }))).status).toBe(201);
  expect((await save(expense({ occurred_on: '2026-01-21' }))).body.error.code).toBe('INVALID_TRANSITION');
  await company.run((tx) => setProjectStatus(tx, company.project, 'active', 'Regresó'));
  await company.run((tx) => setProjectStatus(tx, company.project, 'suspended', 'Otra vez'));
  expect((await save(expense({ occurred_on: '2026-01-21' }))).status).toBe(201);
});

test('each role sees what it should', async () => {
  const other = await addProject();
  const resident = await as('resident');
  const mine = (await save(expense({ occurred_on: '2026-01-10' }))).body.id;
  await as('accountant');
  const [theirs, elsewhere, office] = [(await save(expense())).body.id, (await save(expense({ project_id: other, occurred_on: '2026-01-19' }))).body.id, (await save(expense({ project_id: null, occurred_on: '2026-01-20' }))).body.id];
  const seen = async () => (await list()).data.map(({ id }: { id: string }) => id);
  expect(await seen()).toEqual([office, elsewhere, theirs, mine]);
  const first = await list('?limit=2');
  expect((await list(`?limit=2&cursor=${first.next_cursor}`)).data.map(({ id }: { id: string }) => id)).toEqual([theirs, mine]);
  const broken = Buffer.from(JSON.stringify(['2026-99-01', theirs])).toString('base64url');
  expect((await list(`?cursor=${broken}`)).error.code).toBe('VALIDATION_FAILED');
  expect((await list(`?project_id=${other}&status=pending`)).data.map(({ id }: { id: string }) => id)).toEqual([elsewhere]);
  await as('manager');
  expect(await seen()).toEqual([theirs, mine]);
  expect([(await open(theirs)).status, (await open(elsewhere)).status, (await open(office)).status]).toEqual([200, 404, 404]);
  expect((await save(expense({ project_id: other }))).status).toBe(404);
  vi.mocked(currentIdentity).mockResolvedValue(resident);
  expect(await seen()).toEqual([mine]);
  expect([(await open(mine)).status, (await open(theirs)).status]).toEqual([200, 404]);
  await run(sql`update project_members set removed_at = now()`);
  expect([await seen(), (await open(mine)).status]).toEqual([[], 404]);
});
