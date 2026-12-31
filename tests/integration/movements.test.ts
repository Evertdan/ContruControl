import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { POST as cancelPost } from '@/app/api/transactions/[id]/cancel/route';
import * as one from '@/app/api/transactions/[id]/route';
import { GET, POST } from '@/app/api/transactions/route';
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

const as = async (role: Role, projects = [company.project]) => {
  const session = await signIn(company, role, projects);
  vi.mocked(currentIdentity).mockResolvedValue(session);
  return session;
};
const run = (query: ReturnType<typeof sql>) => company.run((tx) => tx.execute(query)).then(({ rows }) => rows);
const read = async (answer: Response) => ({ status: answer.status, body: await answer.json() });
const post = async (body: object) => read(await POST(new Request('https://app.test/', { method: 'POST', body: JSON.stringify(body) })));
const base = { total_cents: 11_600_00, has_invoice: true, payment_method: 'transfer', occurred_on: '2026-01-18' };
const income = (changes = {}) => ({ id: randomUUID(), type: 'income', category: 'rental', description: 'Renta de andamios', project_id: company.project, ...base, ...changes });
const expense = (changes = {}) => ({ id: randomUUID(), type: 'expense', category: 'materials', description: 'Cemento', project_id: company.project, budget_category_id: line, ...base, ...changes });
const list = async (query = '') => (await read(await GET(new Request(`https://app.test/?${query}`)))).body;
const open = async (id: string) => read(await one.GET(new Request('https://app.test/'), { params: Promise.resolve({ id }) }));

test('an income needs no approval, separates its VAT and charges no cost', async () => {
  await as('manager');
  const asked = income({ total_cents: 500_000_00 });
  const first = await post(asked);
  expect(first).toMatchObject({ status: 201, body: { type: 'income', status: 'approved', required_approver: null, subtotal_cents: 431_034_48, tax_cents: 68_965_52, folio: expect.stringMatching(/^TRX-/) } });
  expect(await post(asked)).toEqual({ ...first, status: 200 });
  expect((await post({ ...asked, total_cents: 1 })).body.error.code).toBe('IDEMPOTENCY_CONFLICT');
  expect(await run(sql`select id from cost_entries`)).toEqual([]);
  expect(await run(sql`select entity_type, summary from audit_log where action = 'income.create'`)).toEqual([{ entity_type: 'income', summary: expect.stringContaining('Registró el ingreso TRX-') }]);
  await run(sql`update projects set status = 'completed', status_changed_at = '2026-01-10T18:00:00Z'`);
  expect((await post(income({ category: 'settlement' }))).status).toBe(201);
  expect((await post(expense())).body.error.code).toBe('INVALID_TRANSITION');
  for (const wrong of [{ category: 'materials' }, { occurred_on: '2999-01-01' }, { project_id: null }, { budget_category_id: line }]) expect((await post(income(wrong))).status).toBe(422);
  expect((await post(income({ occurred_on: '1999-12-31' }))).body.error).toMatchObject({ message: 'Revisa los datos del ingreso.', fields: { occurred_on: 'Revisa la fecha.' } });
  expect((await post(income({ occurred_on: '2999-01-01' }))).body.error).toMatchObject({ message: 'Revisa los datos del ingreso.', fields: { occurred_on: 'La fecha no puede ser futura.' } });
  expect((await post(expense({ occurred_on: '2999-01-01' }))).body.error).toMatchObject({ message: 'Revisa los datos del gasto.', fields: { occurred_on: 'La fecha no puede ser futura.' } });
});

test('money that has its own account is collected there, not written again', async () => {
  const account = (source: string) => run(sql`insert into receivables (id, organization_id, created_by, debtor_name, project_id, source_type, source_id, description, due_date, subtotal_cents, tax_cents, total_cents)
    values (${randomUUID()}, ${company.id}, 'user', 'Ana', ${company.project}, ${source}, ${source === 'estimate' ? randomUUID() : null}, 'Cuenta', '2026-01-30', 1000, 160, 1160)`);
  expect((await post(income({ category: 'advance' }))).status).toBe(201);
  await account('advance');
  expect((await post(income({ category: 'advance' }))).body.error).toMatchObject({ code: 'VALIDATION_FAILED', message: 'Revisa los datos del ingreso.', fields: { category: expect.stringContaining('Registra ahí el cobro') } });
  expect((await post(income({ category: 'estimate' }))).status).toBe(201);
  await account('estimate');
  expect((await post(income({ category: 'estimate' }))).status).toBe(422);
  await run(sql`update receivables set status = 'cancelled'`);
  expect((await post(income({ category: 'estimate' }))).status).toBe(201);
});

test('who cannot see incomes neither saves nor finds them', async () => {
  const [{ body: money }, { body: cost }] = [await post(income()), await post(expense())];
  await as('resident');
  expect((await post(income())).status).toBe(403);
  await run(sql`update transactions set created_by = 'someone'`);
  const { userId } = await as('resident');
  await run(sql`update transactions set created_by = ${userId}`);
  expect((await list()).data.map(({ id }: { id: string }) => id)).toEqual([cost.id]);
  expect([(await list('type=income')).data, (await open(money.id)).status, (await open(cost.id)).status]).toEqual([[], 404, 200]);
  await as('manager', []);
  expect((await list()).data).toEqual([]);
  expect((await post(income())).status).toBe(404);
});

test('the movements are filtered by date, project, type, category, line, state and amount', async () => {
  const first = (await post(income({ occurred_on: '2026-01-10' }))).body.id;
  const second = (await post(expense({ occurred_on: '2026-01-15', total_cents: 500 }))).body.id;
  const third = (await post(expense({ occurred_on: '2026-01-20', category: 'labor', budget_category_id: null, project_id: null }))).body.id;
  await run(sql`update transactions set status = 'pending' where id = ${third}`);
  const seen = async (query: string) => (await list(query)).data.map(({ id }: { id: string }) => id);
  expect(await seen('')).toEqual([third, second, first]);
  expect(await seen('type=income')).toEqual([first]);
  expect(await seen('type=expense')).toEqual([third, second]);
  expect(await seen('from=2026-01-10&to=2026-01-15')).toEqual([second, first]);
  expect(await seen('category=labor')).toEqual([third]);
  expect(await seen(`project_id=${company.project}`)).toEqual([second, first]);
  expect(await seen(`budget_category_id=${line}`)).toEqual([second]);
  expect(await seen('status=pending')).toEqual([third]);
  expect(await seen('min_cents=501')).toEqual([third, first]);
  expect(await seen('max_cents=500')).toEqual([second]);
  for (const wrong of ['from=ayer', 'from=0000-01-01', 'min_cents=-1', 'max_cents=', 'type=otro', 'status=x']) expect((await list(wrong)).error.code).toBe('VALIDATION_FAILED');
  // An income is never edited nor corrected as if it were an expense.
  const edited = await one.PATCH(new Request('https://app.test/', { method: 'PATCH', body: JSON.stringify({ version: 1, ...base, category: 'materials', description: 'Cemento' }) }), { params: Promise.resolve({ id: first }) });
  expect(edited.status).toBe(404);
});

test('a movement is cancelled with a reason, stays, and its cost goes back to the project', async () => {
  const cancel = async (id: string, body: object) => read(await cancelPost(new Request('https://app.test/', { method: 'POST', body: JSON.stringify(body) }), { params: Promise.resolve({ id }) }));
  const [{ body: cost }, { body: money }] = [await post(expense()), await post(income())];
  const waiting = (await post(expense())).body.id;
  await run(sql`update transactions set status = 'pending' where id = ${waiting}`);
  const spent = async () => (await open(cost.id)).body.budget_line.spent_cents;
  await run(sql`insert into cost_entries (id, organization_id, created_by, project_id, budget_category_id, category, occurred_on, amount_cents, source_type, source_id) select gen_random_uuid(), organization_id, created_by, project_id, budget_category_id, category, occurred_on, -amount_cents, 'reversal', id from cost_entries where source_id = ${waiting}`);
  expect(await spent()).toBe(10_000_00);
  for (const role of ['manager', 'resident'] as const) {
    await as(role);
    expect((await cancel(cost.id, { version: 1, reason: 'Repetido' })).status).toBe(403);
  }
  await as('accountant');
  expect((await cancel(cost.id, { version: 1, reason: ' ' })).body.error.fields).toHaveProperty('reason');
  expect((await cancel(cost.id, { version: 9, reason: 'Repetido' })).body.error.code).toBe('VERSION_CONFLICT');
  expect((await cancel(waiting, { version: 2, reason: 'Repetido' })).body.error.code).toBe('INVALID_TRANSITION');
  const [first, second] = await Promise.all([cancel(cost.id, { version: 1, reason: 'Repetido' }), cancel(cost.id, { version: 1, reason: 'Repetido' })]);
  expect([first, first.body.status, first.body.decision_reason]).toEqual([second, 'cancelled', 'Repetido']);
  expect((await cancel(cost.id, { version: 2, reason: 'Otro motivo' })).body.error.code).toBe('INVALID_TRANSITION');
  expect(await spent()).toBe(0);
  expect((await cancel(money.id, { version: 1, reason: 'No llegó' })).body.status).toBe('cancelled');
  expect(await spent()).toBe(0);
  expect((await list('status=cancelled')).data).toHaveLength(2);
  expect(await run(sql`select entity_type, summary from audit_log where action in ('expense.update', 'income.update') order by summary`)).toEqual([
    { entity_type: 'expense', summary: expect.stringContaining('Canceló el gasto') }, { entity_type: 'income', summary: expect.stringContaining('Canceló el ingreso') },
  ]);
  await run(sql`update transactions set source_type = 'payable_payment', source_id = gen_random_uuid(), status = 'approved' where id = ${waiting}`);
  expect((await cancel(waiting, { version: 3, reason: 'Repetido' })).body.error.message).toBe('Este movimiento viene de un cobro o un pago. Cancélalo desde ahí.');
});

test('a movement is found by its description or folio, without accents, with the name of its project', async () => {
  const { body } = await post(expense({ description: 'Diésel, 200 L' }));
  await post(expense({ description: 'Grava' }));
  const found = async (q: string) => (await list(`q=${encodeURIComponent(q)}`)).data.map(({ description }: { description: string }) => description);
  expect([await found('diesel'), await found(body.folio), await found('nada')]).toEqual([['Diésel, 200 L'], ['Diésel, 200 L'], []]);
  const [{ name }] = (await run(sql`select name from projects`)) as [{ name: string }];
  expect((await list('q=diesel')).data[0]).toMatchObject({ id: body.id, project_name: name });
});
