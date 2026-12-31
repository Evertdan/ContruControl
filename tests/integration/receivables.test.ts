import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { POST as PAY } from '@/app/api/receivables/[id]/payments/route';
import { GET as READ, PATCH } from '@/app/api/receivables/[id]/route';
import { GET as LIST, POST } from '@/app/api/receivables/route';
import { POST as RECORD } from '@/app/api/transactions/route';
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
beforeEach(async () => { company = await createCompany(db); await as('accountant'); });
afterAll(() => db.$client.end());

const as = async (role: Role, projects = [company.project]) => vi.mocked(currentIdentity).mockResolvedValue(await signIn(company, role, projects));
const run = async (query: ReturnType<typeof sql>) => (await company.run((tx) => tx.execute(query))).rows;
const answerOf = async (response: Promise<Response>) => { const answer = await response; return { status: answer.status, body: await answer.json() }; };
const send = (body: unknown) => new Request('https://app.test/', { method: 'POST', body: JSON.stringify(body) });
const at = (id: string) => ({ params: Promise.resolve({ id }) });
/** This many days from today, for the company. */
const day = async (days: number) => (await run(sql`select ((now() at time zone timezone)::date + ${days}::int)::text as day from organizations where id = ${company.id}`))[0]!.day as string;
const other = async (more = {}) => ({ id: randomUUID(), source_type: 'other', description: 'Renta de andamios', debtor_name: 'Constructora Norte', due_date: await day(3), total_cents: 1160_00, has_invoice: true, ...more });
const advance = async (more = {}) => ({ id: randomUUID(), source_type: 'advance', project_id: company.project, description: 'Segundo anticipo', due_date: await day(20), total_cents: 60_000_00, ...more });
const create = (body: object) => answerOf(POST(send(body)));
const list = async (query = '') => (await answerOf(LIST(new Request(`https://app.test/${query}`)))).body;

test('an advance is owed by the client of the project, with its VAT apart, and asking again creates one', async () => {
  const body = await advance();
  const [first, again] = [await create(body), await create(body)];
  expect([first.status, again.status]).toEqual([201, 200]);
  expect(first.body).toMatchObject({ source_type: 'advance', debtor_name: 'Cliente ficticio', project_id: company.project, total_cents: 60_000_00, subtotal_cents: 51_724_14, tax_cents: 8_275_86, pending_cents: 60_000_00, status: 'open' });
  expect((await create({ ...body, total_cents: 1 })).status).toBe(409);
  await run(sql`update clients set name = 'Otro nombre'`);
  await run(sql`update projects set status = 'cancelled', tax_rate = 0.08 where id = ${company.project}`);
  expect((await create(body)).body).toEqual(again.body);
  expect(await run(sql`select id from receivables`)).toHaveLength(1);
  expect(await run(sql`select summary, project_id from audit_log where entity_type = 'receivable'`)).toEqual([{ summary: 'Creó la cuenta por cobrar: Segundo anticipo.', project_id: company.project }]);
});

test('another account may be of anybody, and without an invoice it has no VAT', async () => {
  expect((await create(await other())).body).toMatchObject({ debtor_name: 'Constructora Norte', project_id: null, subtotal_cents: 1000_00, tax_cents: 160_00 });
  expect((await create(await other({ has_invoice: false }))).body).toMatchObject({ subtotal_cents: 1160_00, tax_cents: 0 });
  expect((await create(await other({ debtor_name: null }))).body.error.fields).toHaveProperty('debtor_name');
  const [{ id: client_id }] = (await run(sql`select id from clients`)) as [{ id: string }];
  expect((await create(await other({ client_id }))).body.error.fields).toHaveProperty('debtor_name');
  const ofClient = await other({ client_id, debtor_name: null });
  expect([(await create(ofClient)).status, (await create(ofClient)).status, (await create({ ...ofClient, has_invoice: false })).status]).toEqual([201, 200, 409]);
  expect((await create(await other({ source_type: 'estimate' }))).status).toBe(422);
  await run(sql`update projects set status = 'cancelled' where id = ${company.project}`);
  expect((await create(await advance())).body.error.code).toBe('INVALID_TRANSITION');
  expect((await create(await advance({ project_id: '' }))).body.error.fields).toEqual({ project_id: 'Elige la obra.' });
});

test('the late ones and the next ones go apart, with the totals of today', async () => {
  for (const [description, days] of [['Hoy', 0], ['Ayer', -1], ['Después', 8], ['En siete días', 7]] as const) await create(await other({ description, due_date: await day(days), total_cents: 100_00 }));
  const paid = (await create(await other({ description: 'Pagada', due_date: await day(-5), total_cents: 100_00 }))).body.id;
  await PAY(send({ id: randomUUID(), amount_cents: 100_00, paid_on: await day(0), payment_method: 'cash' }), at(paid));
  const seen = async (query: string) => (await list(query)).data.map((one: { description: string; due: string }) => [one.description, one.due]);
  expect(await seen('')).toEqual([['Ayer', 'overdue'], ['Hoy', 'soon'], ['En siete días', 'soon'], ['Después', 'later']]);
  expect(await seen('?view=overdue')).toEqual([['Ayer', 'overdue']]);
  expect(await seen('?view=upcoming&q=dias')).toEqual([['En siete días', 'soon']]);
  expect(await seen('?view=paid')).toEqual([['Pagada', null]]);
  const first = await list('?limit=3');
  expect(first).toMatchObject({ today: await day(0), totals: { pending: { count: 4, cents: 400_00 }, overdue: { count: 1, cents: 100_00 }, soon: { count: 2, cents: 200_00 } } });
  expect(await seen(`?limit=3&cursor=${first.next_cursor}`)).toEqual([['Después', 'later']]);
});

test('its payments come with it, and only its text and its date change', async () => {
  const { id } = (await create(await other())).body;
  await PAY(send({ id: randomUUID(), amount_cents: 160_00, paid_on: await day(0), payment_method: 'cash' }), at(id));
  const { body } = await answerOf(READ(new Request('https://app.test/'), at(id)));
  expect(body).toMatchObject({ status: 'partial', pending_cents: 1000_00, payments: [{ amount_cents: 160_00, payment_method: 'cash', cancelled_at: null }] });
  const change = { version: body.version, description: 'Renta de enero', due_date: await day(9) };
  expect((await answerOf(PATCH(send({ ...change, total_cents: 5 }), at(id)))).status).toBe(422);
  expect((await answerOf(PATCH(send(change), at(id)))).body).toMatchObject({ description: 'Renta de enero', due_date: change.due_date, total_cents: 1160_00, pending_cents: 1000_00 });
  expect((await answerOf(PATCH(send({ ...change, description: 'Otra' }), at(id)))).body.error.code).toBe('VERSION_CONFLICT');
});

test('the account of an estimate and a closed one are not edited', async () => {
  const { id, version } = (await create(await other())).body;
  const change = { version, description: 'Renta de enero', due_date: await day(9) };
  for (const values of [sql`status = 'cancelled'`, sql`status = 'open', source_type = 'estimate', source_id = ${randomUUID()}`]) {
    await run(sql`update receivables set ${values} where id = ${id}`);
    expect((await answerOf(PATCH(send(change), at(id)))).body.error.code).toBe('INVALID_TRANSITION');
  }
});

test('a manager reaches the accounts of their projects, and a resident none', async () => {
  const [mine, general] = [(await create(await advance())).body.id, (await create(await other())).body.id];
  await as('manager');
  expect((await list()).data.map(({ id }: { id: string }) => id)).toEqual([mine]);
  expect((await list()).totals.pending).toEqual({ count: 1, cents: 60_000_00 });
  expect((await answerOf(READ(new Request('https://app.test/'), at(general)))).status).toBe(404);
  expect((await create(await other())).body.error.fields).toHaveProperty('project_id');
  expect((await answerOf(PATCH(send({ version: 1, description: 'Otra', due_date: await day(1) }), at(mine)))).status).toBe(403);
  await as('manager', []);
  expect((await list()).data).toEqual([]);
  expect((await create(await advance())).status).toBe(404);
  await as('resident');
  expect((await answerOf(LIST(new Request('https://app.test/')))).status).toBe(403);
  expect((await answerOf(READ(new Request('https://app.test/'), at(mine)))).status).toBe(403);
  expect((await create(await advance())).status).toBe(403);
});

test('nothing that is collected of an exempt project has VAT, and asking again creates one', async () => {
  await run(sql`update projects set tax_kind = 'exempt', tax_rate = 0 where id = ${company.project}`);
  for (const body of [await advance(), await other({ project_id: company.project })]) {
    const first = await create(body);
    expect(first).toMatchObject({ status: 201, body: { tax_cents: 0, subtotal_cents: body.total_cents } });
    expect(await create(body)).toEqual({ status: 200, body: first.body });
  }
  const income = (project_id: string | null) => answerOf(RECORD(send({ id: randomUUID(), type: 'income', total_cents: 1160_00, category: 'other', project_id, description: 'Trabajo extra', occurred_on: '2026-01-05', payment_method: 'transfer', has_invoice: true })));
  expect((await income(company.project)).body).toMatchObject({ tax_cents: 0, subtotal_cents: 1160_00 });
  expect((await income(null)).body).toMatchObject({ tax_cents: 160_00 });
});
