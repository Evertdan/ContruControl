import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { POST as decidePost } from '@/app/api/transactions/[id]/decide/route';
import { POST as requestPost } from '@/app/api/transactions/[id]/request-correction/route';
import { POST as resubmitPost } from '@/app/api/transactions/[id]/resubmit/route';
import { GET, PATCH } from '@/app/api/transactions/[id]/route';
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
let author: string;
let line: string;
beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  vi.stubEnv('DATABASE_URL', url);
});
beforeEach(async () => {
  company = await createCompany(db);
  line = randomUUID();
  await run(sql`insert into budget_categories (id, organization_id, created_by, project_id, name, adjustment_cents) values (${line}, ${company.id}, 'user', ${company.project}, 'Cimentación', 9500000)`);
  author = await as('resident');
});
afterAll(() => db.$client.end());

const as = async (role: Role, projects = [company.project]) => {
  const session = await signIn(company, role, projects);
  vi.mocked(currentIdentity).mockResolvedValue(session);
  return session.userId;
};
const run = (query: ReturnType<typeof sql>) => company.run((tx) => tx.execute(query)).then(({ rows }) => rows);
const read = async (answer: Response) => ({ status: answer.status, body: await answer.json() });
const post = (body: object) => new Request('https://app.test/', { method: 'POST', body: JSON.stringify(body) });
const on = (id: string) => ({ params: Promise.resolve({ id }) });
const captured = (total_cents: number, changes = {}) => ({
  total_cents, has_invoice: true, category: 'machinery_rental', payment_method: 'transfer', description: 'Retroexcavadora', occurred_on: '2026-01-18', project_id: company.project, budget_category_id: line, ...changes,
});
const spend = async (total_cents: number, changes = {}) => (await read(await POST(post({ id: randomUUID(), type: 'expense', ...captured(total_cents, changes) })))).body;
const resubmit = async (id: string, version: number, total_cents: number, changes = {}) => read(await resubmitPost(post({ version, ...captured(total_cents, changes) }), on(id)));
const edit = async (id: string, version: number, total_cents: number, changes = {}) => read(await PATCH(post({ version, ...captured(total_cents, changes) }), on(id)));
const decide = async (id: string, body: object = {}) => read(await decidePost(post({ version: 1, decision: 'approved', ...body }), on(id)));
const open = async (id: string) => (await read(await GET(new Request('https://app.test/'), on(id)))).body;
const costs = () => run(sql`select amount_cents::int as amount, budget_category_id as line, source_id from cost_entries`);
const notices = () => run(sql`select user_id, severity, title, body from notifications`);

test('approving charges the project once, without the VAT that is recovered, and tells who captured it', async () => {
  const { id, status } = await spend(11_600_00);
  expect([status, await costs()]).toEqual(['pending', []]);
  await as('manager');
  expect((await open(id)).budget_line).toEqual({ name: 'Cimentación', budget_cents: 95_000_00, spent_cents: 0 });
  const answers = await Promise.all([decide(id), decide(id)]);
  expect(answers.map(({ status }) => status)).toEqual([200, 200]);
  expect(answers[0]!.body).toMatchObject({ status: 'approved', version: 2, decision_reason: null });
  expect(await costs()).toEqual([{ amount: 10_000_00, line, source_id: id }]);
  expect((await open(id)).budget_line.spent_cents).toBe(10_000_00);
  await run(sql`update team_members set name = 'Luis' where user_id = ${author}`);
  expect((await open(id)).names).toEqual({ project: expect.any(String), supplier: null, author: 'Luis', decider: expect.stringContaining('@ejemplo.test') });
  expect(await notices()).toEqual([{ user_id: author, severity: 'info', title: 'Gasto autorizado', body: 'Retroexcavadora' }]);
  expect(await run(sql`select summary, project_id from audit_log where action = 'expense.approve'`)).toEqual([{ summary: expect.stringMatching(/^Autorizó el gasto TRX-\d{4}-\d{6}: Retroexcavadora\.$/), project_id: company.project }]);
  expect((await decide(id, { version: 2, decision: 'rejected', reason: 'Precio alto' })).body.error.code).toBe('INVALID_TRANSITION');
});

test('rejecting needs a reason, which the person who captured it sees', async () => {
  const { id } = await spend(5_000_00);
  await as('manager');
  for (const reason of [undefined, '  ']) expect((await decide(id, { decision: 'rejected', reason })).body.error.fields).toHaveProperty('reason');
  expect((await decide(id, { decision: 'rejected', reason: 'Falta el comprobante' })).body).toMatchObject({ status: 'rejected', decision_reason: 'Falta el comprobante' });
  expect((await decide(id, { decision: 'rejected', reason: 'Falta el comprobante' })).status).toBe(200);
  expect((await decide(id, { decision: 'rejected', reason: 'Otro motivo' })).body.error.code).toBe('INVALID_TRANSITION');
  expect([await costs(), await notices()]).toEqual([[], [{ user_id: author, severity: 'warning', title: 'Corrige un gasto', body: 'Retroexcavadora: Falta el comprobante' }]]);
});

test('each one approves up to their limit, and nobody their own except the Admin', async () => {
  const [small, big] = [await spend(2_001_00), await spend(20_001_00, { occurred_on: '2026-01-19' })];
  expect([(await decide(small.id)).status, (await open(small.id)).budget_line]).toEqual([403, undefined]);
  await as('accountant');
  expect((await decide(small.id)).status).toBe(403);
  await as('manager', []);
  expect((await decide(small.id)).status).toBe(404);
  await as('manager');
  expect([(await decide(small.id)).status, (await decide(big.id)).status]).toEqual([200, 403]);
  const own = await spend(3_000_00);
  expect((await decide(own.id)).body.error).toMatchObject({ code: 'FORBIDDEN', message: 'No puedes autorizar un gasto que registraste. Lo autoriza un Admin.' });
  const admin = await as('admin');
  expect([(await decide(big.id)).status, (await decide(own.id)).status]).toEqual([200, 200]);
  const mine = randomUUID();
  await run(sql`insert into transactions (id, organization_id, created_by, project_id, type, category, description, occurred_on, subtotal_cents, total_cents, payment_method, required_approver)
    values (${mine}, ${company.id}, ${admin}, ${company.project}, 'expense', 'materials', 'Cemento', '2026-01-18', 100, 100, 'cash', 'admin')`);
  expect((await decide(mine)).body.status).toBe('approved');
  expect(await notices()).toHaveLength(3); // not to oneself
});

test('without a manager in the project, the Admin approves what a manager would', async () => {
  const { id, status } = await spend(3_000_00);
  expect([status, await run(sql`select required_approver from transactions where id = ${id}`)]).toEqual(['pending', [{ required_approver: 'manager' }]]);
  expect(await run(sql`select 1 from team_members where role = 'manager'`)).toEqual([]);
  await as('admin');
  expect((await decide(id)).body).toMatchObject({ status: 'approved', version: 2 });
  expect(await costs()).toHaveLength(1);
});

test('a change that the person did not see stops the approval', async () => {
  const { id } = await spend(5_000_00);
  await run(sql`update transactions set total_cents = 900000, subtotal_cents = 900000, tax_cents = 0 where id = ${id}`);
  await as('manager');
  expect(await decide(id)).toMatchObject({ status: 409, body: { error: { code: 'VERSION_CONFLICT', current: { total_cents: 9_000_00 } } } });
  expect(await costs()).toEqual([]);
});

test('an expense that changes project during the approval is not approved without its cost', async () => {
  await as('accountant');
  const { id } = await spend(5_000_00, { project_id: null, budget_category_id: null });
  await as('admin');
  let answer: ReturnType<typeof decide>;
  await company.run(async (tx) => {
    await tx.execute(sql`update transactions set project_id = ${company.project} where id = ${id}`);
    answer = decide(id, { version: 2 });
    await expect.poll(async () => (await db.execute(sql`select 1 from pg_stat_activity where wait_event_type = 'Lock' and query ilike '%"transactions"%for%update%'`)).rows.length, { timeout: 10_000 }).toBeGreaterThan(0);
  });
  expect((await answer!).body.error.code).toBe('VERSION_CONFLICT');
  expect([(await open(id)).status, await costs()]).toEqual(['pending', []]);
});

test('a rejected expense is corrected and waits again, even within the limit', async () => {
  const { id, folio } = await spend(24_350_00);
  const resident = vi.mocked(currentIdentity).getMockImplementation()!;
  expect((await resubmit(id, 1, 100)).body.error).toMatchObject({ code: 'INVALID_TRANSITION', message: 'Este gasto ya espera autorización.' });
  await as('admin');
  await decide(id, { decision: 'rejected', reason: 'Precio alto' });
  await as('resident');
  expect((await resubmit(id, 2, 1_000_00)).status).toBe(404); // of another person
  await as('manager');
  expect((await resubmit(id, 2, 1_000_00)).status).toBe(403);
  vi.mocked(currentIdentity).mockImplementation(resident);
  expect((await resubmit(id, 1, 1_160_00)).body.error.code).toBe('VERSION_CONFLICT');
  const again = await resubmit(id, 2, 1_160_00);
  expect(again).toMatchObject({ status: 200, body: { status: 'pending', folio, version: 3, decision_reason: null, decided_by: null, required_approver: 'manager', total_cents: 1_160_00, tax_cents: 160_00 } });
  expect(await resubmit(id, 2, 1_160_00)).toEqual(again); // the phone lost the answer
  await as('manager');
  expect((await decide(id, { version: 3 })).body.status).toBe('approved');
  expect(await costs()).toMatchObject([{ amount: 1_000_00 }]);
  vi.mocked(currentIdentity).mockImplementation(resident);
  expect((await resubmit(id, 4, 100)).body.error.code).toBe('INVALID_TRANSITION');
});

test('an edit never opens an approved expense, and a rejected one waits again', async () => {
  const [approved, rejected] = [await spend(5_000_00), await spend(6_000_00)];
  await as('admin');
  await decide(approved.id);
  await decide(rejected.id, { decision: 'rejected', reason: 'Precio alto' });
  const charged = await costs();
  expect((await edit(approved.id, 2, 100)).body.error.code).toBe('INVALID_TRANSITION');
  expect(await costs()).toEqual(charged);
  expect((await edit(rejected.id, 2, 6_500_00)).body).toMatchObject({ status: 'pending', decision_reason: null, decided_by: null });
});

test('the limits of a correction are those of who captured it, with the current limits', async () => {
  const small = await spend(3_000_00);
  const { id } = await spend(4_000_00);
  await as('manager');
  expect((await edit(small.id, 1, 100)).status).toBe(403);
  await as('accountant');
  // Its own amount does not count twice, and that of the other one does.
  expect((await edit(id, 1, 17_000_00)).body).toMatchObject({ required_approver: 'manager', status: 'pending' });
  expect((await edit(id, 2, 17_000_01)).body.required_approver).toBe('admin');
  await run(sql`update organizations set auto_approve_limit_cents = 0, manager_approve_limit_cents = 100 where id = ${company.id}`);
  expect((await edit(small.id, 1, 3_000_01)).body.required_approver).toBe('admin');
  expect((await edit(id, 3, 100, { occurred_on: '2999-01-01' })).body.error.fields).toHaveProperty('occurred_on');
  expect((await edit(id, 3, 100, { project_id: null, budget_category_id: null })).body).toMatchObject({ project_id: null, budget_category_id: null });
  // It is logged in the project that it left, so the phones there forget it.
  expect(await run(sql`select project_id from change_log order by seq desc limit 1`)).toEqual([{ project_id: company.project }]);
});

test('a correction counts what was captured the same day as that expense, and never itself', async () => {
  const old = await spend(3_000_00);
  const sameDay = await spend(4_000_00, { occurred_on: '2026-01-11' });
  await run(sql`update transactions set created_at = created_at - interval '5 days'`);
  const today = await spend(9_000_00, { occurred_on: '2026-01-12' });
  await as('accountant');
  const version = async (id: string) => (await open(id)).version;
  // 4,000 of that day and not the 9,000 of today.
  expect((await edit(old.id, await version(old.id), 16_000_00)).body.required_approver).toBe('manager');
  expect((await edit(old.id, await version(old.id), 16_000_01)).body.required_approver).toBe('admin');
  // The one of today only has itself, until it takes the date of another.
  expect((await edit(today.id, await version(today.id), 20_000_00, { occurred_on: '2026-01-12' })).body.required_approver).toBe('manager');
  expect((await edit(today.id, await version(today.id), 16_000_01, { occurred_on: '2026-01-11' })).body.required_approver).toBe('admin');
  // One that was rejected and is sent again days later follows the same rule.
  vi.mocked(currentIdentity).mockResolvedValue({ userId: author, organizationId: company.id });
  await run(sql`update transactions set status = 'rejected', decision_reason = 'Repetido' where id = ${old.id}`);
  expect((await resubmit(old.id, await version(old.id), 16_000_00)).body).toMatchObject({ status: 'pending', required_approver: 'manager' });
  expect(sameDay.status).toBe('pending');
});

test('the copy that corrects an expense counts on the day when that expense was captured', async () => {
  const { id } = await spend(1_000_00);
  await as('manager');
  await decide(id);
  await run(sql`update transactions set created_at = created_at - interval '5 days'`);
  const copy = (await read(await requestPost(post({ version: (await open(id)).version, wrong: 'amount', note: null }), on(id)))).body;
  vi.mocked(currentIdentity).mockResolvedValue({ userId: author, organizationId: company.id });
  expect((await resubmit(copy.id, copy.version, 2_000_00)).body.status).toBe('pending');
  expect((await spend(100, { occurred_on: '2026-01-12' })).status).toBe('approved'); // the 2,000 are not of today
});

test('asking to correct an approved expense cancels it, returns its cost and leaves a copy with its receipts', async () => {
  const request = async (id: string, version: number, body: object = {}) => read(await requestPost(post({ version, wrong: 'receipt', note: 'No se alcanza a leer', ...body }), on(id)));
  const { id, folio } = await spend(1_160_00);
  const resident = vi.mocked(currentIdentity).getMockImplementation()!;
  const file = randomUUID();
  await run(sql`insert into files (id, organization_id, created_by, storage_key, original_name, mime_type, size_bytes, status) values (${file}, ${company.id}, ${author}, ${file}, 'ticket.jpg', 'image/jpeg', 10, 'ready')`);
  await run(sql`insert into file_links (id, organization_id, created_by, file_id, entity_type, entity_id) values (${randomUUID()}, ${company.id}, ${author}, ${file}, 'transaction', ${id})`);
  expect((await request(id, 1)).status).toBe(403);
  await as('manager');
  expect((await request(id, 1, { wrong: 'x' })).body.error.fields).toHaveProperty('wrong');
  expect((await request(id, 9)).body.error.code).toBe('VERSION_CONFLICT');
  const waiting = await spend(5_000_00);
  const paid = randomUUID();
  await run(sql`insert into transactions (id, organization_id, created_by, project_id, type, category, description, occurred_on, subtotal_cents, total_cents, payment_method, status, source_type, source_id)
    values (${paid}, ${company.id}, 'user', ${company.project}, 'expense', 'materials', 'Pago', '2026-01-18', 100, 100, 'cash', 'approved', 'payable_payment', ${randomUUID()})`);
  for (const refused of [waiting.id, paid]) expect((await request(refused, 1)).body.error.code).toBe('INVALID_TRANSITION');
  expect([(await open(waiting.id)).status, (await open(paid)).status]).toEqual(['pending', 'approved']);
  const [one, other] = await Promise.all([request(id, 1), request(id, 1)]);
  expect(one).toEqual(other);
  expect(one).toMatchObject({ status: 200, body: { status: 'rejected', replaces_id: id, created_by: author, total_cents: 1_160_00, decision_reason: 'Comprobante: No se alcanza a leer' } });
  expect(one.body.folio).not.toBe(folio);
  expect(await open(id)).toMatchObject({ status: 'cancelled', folio, total_cents: 1_160_00, budget_line: { spent_cents: 0 } });
  expect((await costs()).map(({ amount }) => amount).sort()).toEqual([-1_000_00, 1_000_00]);
  expect(await run(sql`select file_id from file_links where entity_id = ${one.body.id}`)).toEqual([{ file_id: file }]);
  expect(await notices()).toEqual([{ user_id: author, severity: 'warning', title: 'Corrige un gasto', body: 'Retroexcavadora: Comprobante: No se alcanza a leer' }]);
  vi.mocked(currentIdentity).mockImplementation(resident);
  expect((await resubmit(one.body.id, 1, 1_160_00)).body.status).toBe('pending');
  await as('manager');
  expect((await decide(one.body.id, { version: 2 })).body.status).toBe('approved');
  expect((await open(one.body.id)).budget_line.spent_cents).toBe(1_000_00);

  await as('admin');
  const big = await spend(20_001_00);
  await as('manager');
  expect((await request(big.id, 1)).status).toBe(403);
});
