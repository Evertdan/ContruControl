import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { POST as CANCEL } from '@/app/api/salary-advances/[id]/cancel/route';
import { GET as READ } from '@/app/api/salary-advances/[id]/route';
import { GET, POST } from '@/app/api/salary-advances/route';
import { POST as CANCEL_MOVEMENT } from '@/app/api/transactions/[id]/cancel/route';
import type { Role } from '@/core/shared/permissions';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { currentIdentity } from '@/lib/server/session';
import { createCompany, signIn } from './fixtures';

vi.mock('@/lib/server/session', () => ({ currentIdentity: vi.fn(async () => null) }));

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
let company: Awaited<ReturnType<typeof createCompany>>;
let [jose, ana] = ['', ''];
beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  vi.stubEnv('DATABASE_URL', url);
});
beforeEach(async () => {
  company = await createCompany(db);
  [jose, ana] = [randomUUID(), randomUUID()];
  for (const [id, name] of [[jose, 'José'], [ana, 'Ana']]) await run(sql`insert into employees (id, organization_id, created_by, name, kind, category, daily_wage_cents) values (${id}, ${company.id}, 'user', ${name}, 'site', 'Albañil', 40000)`);
  await run(sql`insert into employee_projects (id, organization_id, created_by, employee_id, project_id) values (${randomUUID()}, ${company.id}, 'user', ${jose}, ${company.project})`);
  await as('accountant');
});
afterAll(() => db.$client.end());

const as = async (role: Role, projects: string[] = []) => vi.mocked(currentIdentity).mockResolvedValue(await signIn(company, role, projects));
const run = async (query: ReturnType<typeof sql>) => (await company.run((tx) => tx.execute(query))).rows;
const send = (body: unknown) => new Request('https://app.test/', { method: 'POST', body: JSON.stringify(body) });
const at = (id: string) => ({ params: Promise.resolve({ id }) });
const advance = (more = {}) => ({ id: randomUUID(), employee_id: jose, amount_cents: 50_000, given_on: '2026-01-20', payment_method: 'cash', ...more });
const answerOf = async (response: Promise<Response>) => { const answer = await response; return { status: answer.status, body: await answer.json() }; };
const give = (body: unknown) => answerOf(POST(send(body)));
const cancel = (id: string, body: unknown = { version: 1, reason: 'Se capturó dos veces' }) => answerOf(CANCEL(send(body), at(id)));
const list = (query: Record<string, string> = {}) => answerOf(GET(new Request(`https://app.test/?${new URLSearchParams(query)}`)));
const paid = () => run(sql`select folio, project_id, category, description, occurred_on::text as day, total_cents::int as total, payment_method, status, source_type from transactions order by folio`);

test('an advance is owed by the worker and its money goes out only once', async () => {
  const asked = advance({ notes: 'Para medicinas' });
  const [one, two] = await Promise.all([give(asked), give(asked)]);
  expect([one.status, two.status].sort()).toEqual([200, 201]);
  expect(one.body).toEqual(two.body);
  expect(one.body).toMatchObject({ employee_name: 'José', amount_cents: 50_000, recovered_cents: 0, pending_cents: 50_000, payment_method: 'cash', notes: 'Para medicinas', cancelled_at: null });
  expect(await paid()).toEqual([{ folio: one.body.folio, project_id: null, category: 'labor', description: 'Adelanto a José', day: '2026-01-20', total: 50_000, payment_method: 'cash', status: 'approved', source_type: 'salary_advance' }]);
  // The days worked are the cost of the project, not the money given before.
  expect(await run(sql`select 1 from cost_entries`)).toEqual([]);
  for (const other of [{ amount_cents: 60_000 }, { payment_method: 'transfer' }]) expect((await give({ ...asked, ...other })).status).toBe(409);
  expect(await paid()).toHaveLength(1);
});

test('the balance of a worker adds what each advance still owes', async () => {
  const { body: first } = await give(advance());
  await give(advance({ amount_cents: 30_000, given_on: '2026-01-22' }));
  await give(advance({ employee_id: ana, amount_cents: 7_000 }));
  // A pay returned a part of the first one.
  await run(sql`update salary_advances set recovered_cents = 20000 where id = ${first.id}`);
  const { body } = await list({ employee_id: jose });
  expect([body.pending_cents, body.data.map((one: { pending_cents: number }) => one.pending_cents)]).toEqual([60_000, [30_000, 30_000]]);
  expect((await list()).body.pending_cents).toBe(67_000);
  await run(sql`update salary_advances set recovered_cents = amount_cents where id = ${first.id}`);
  expect((await list({ employee_id: jose, state: 'open' })).body.data).toHaveLength(1);
  const page = (await list({ limit: '1' })).body;
  expect(page.data[0].given_on).toBe('2026-01-22');
  expect((await list({ limit: '5', cursor: page.next_cursor })).body.data).toHaveLength(2);
});

test('cancelling returns the money and the balance, unless a pay already took a part', async () => {
  const { body } = await give(advance());
  expect((await cancel(body.id, { version: 9, reason: 'Error' })).body.error.code).toBe('VERSION_CONFLICT');
  expect((await cancel(body.id)).body).toMatchObject({ pending_cents: 0, cancelled_at: expect.any(String), cancel_reason: 'Se capturó dos veces' });
  expect((await cancel(body.id)).status).toBe(200);
  expect((await cancel(body.id, { version: 2, reason: 'Otro motivo' })).body.error.code).toBe('INVALID_TRANSITION');
  expect((await paid()).map(({ status }) => status)).toEqual(['cancelled']);
  expect((await list()).body.pending_cents).toBe(0);

  const { body: used } = await give(advance());
  await run(sql`update salary_advances set recovered_cents = 1 where id = ${used.id}`);
  expect((await cancel(used.id, { version: 2, reason: 'Error' })).body.error.message).toBe('Este adelanto ya tiene descuentos en la prenómina. No se puede cancelar.');
  // Nor from the movement, which would leave the worker owing money that never went out.
  await as('admin');
  expect((await answerOf(CANCEL_MOVEMENT(send({ version: 1, reason: 'Error' }), at(used.transaction_id)))).body.error.code).toBe('INVALID_TRANSITION');
  expect((await paid()).map(({ status }) => status)).toEqual(['cancelled', 'approved']);
});

test('wrong data is explained and saves nothing', async () => {
  for (const [wrong, field] of [[{ amount_cents: 0 }, 'amount_cents'], [{ given_on: '2999-01-01' }, 'given_on'], [{ payment_method: 'check' }, 'payment_method']] as const) expect((await give(advance(wrong))).body.error.fields).toEqual({ [field]: expect.any(String) });
  expect((await give(advance({ employee_id: randomUUID() }))).status).toBe(404);
  await run(sql`update employees set status = 'terminated', terminated_on = '2026-01-19' where id = ${jose}`);
  expect((await give(advance())).body.error.fields.employee_id).toContain('José ya no trabaja');
  expect([await run(sql`select 1 from salary_advances`), await paid()]).toEqual([[], []]);
  // One given before leaving can still be captured.
  expect((await give(advance({ given_on: '2026-01-19' }))).status).toBe(201);
});

test('a manager only sees those of their projects, and a resident none', async () => {
  const { body } = await give(advance());
  const { body: other } = await give(advance({ employee_id: ana, amount_cents: 7_000 }));
  await as('manager', [company.project]);
  expect((await list()).body).toMatchObject({ pending_cents: 50_000, data: [{ id: body.id }] });
  expect((await answerOf(READ(new Request('https://app.test/'), at(other.id)))).status).toBe(404);
  expect([(await give(advance())).status, (await cancel(body.id)).status]).toEqual([403, 403]);
  await as('resident', [company.project]);
  expect([(await list()).status, (await give(advance())).status]).toEqual([403, 403]);
  company = await createCompany(db);
  await as('admin');
  expect((await list()).body.data).toEqual([]);
  expect((await cancel(body.id)).status).toBe(404);
});
