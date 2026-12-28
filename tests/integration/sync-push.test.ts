import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { POST } from '@/app/api/sync/push/route';
import type { Role } from '@/core/shared/permissions';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { saveOperation } from '@/db/sync';
import { currentIdentity } from '@/lib/server/session';
import { createCompany, signIn } from './fixtures';

vi.mock('@/lib/server/session', () => ({ currentIdentity: vi.fn(async () => null) }));
vi.mock('@/db/sync', async (original) => {
  const real = await original<typeof import('@/db/sync')>();
  return { ...real, saveOperation: vi.fn(real.saveOperation) };
});

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
let company: Awaited<ReturnType<typeof createCompany>>;
let user: string;
beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  vi.stubEnv('DATABASE_URL', url);
});
beforeEach(async () => {
  company = await createCompany(db);
  await as('admin');
});
afterAll(() => db.$client.end());

const run = async (query: ReturnType<typeof sql>) => (await company.run((tx) => tx.execute(query))).rows;
const count = async (table: string) => (await run(sql`select count(*)::int as n from ${sql.identifier(table)}`))[0]!.n;
async function as(role: Role) {
  const session = await signIn(company, role);
  user = session.userId;
  vi.mocked(currentIdentity).mockResolvedValue(session);
}
const line = () => ({ id: randomUUID(), name: 'Obra', unit: 'lote', quantity: '1', unit_cost_cents: 100 });
const draft = (changes = {}) => ({ id: randomUUID(), project_name: 'Casa', advance_rate: '0', markup_rate: '0.25', items: [line()], ...changes });
// The clock of this phone is one day ahead.
const capture = (payload: object = draft(), changes = {}) => ({ id: randomUUID(), type: 'quote.upsert', created_at: new Date(Date.now() + 86_400_000).toISOString(), depends_on: [] as string[], payload, ...changes });
async function push(operations: object[], changes = {}) {
  const answer = await POST(new Request('https://app.test/', { method: 'POST', body: JSON.stringify({ device_id: 'phone', schema_version: 1, user_id: user, organization_id: company.id, operations, ...changes }) }));
  return { status: answer.status, body: await answer.json() };
}
const statuses = async (operations: object[]) => (await push(operations)).body.results.map(({ status }: { status: string }) => status);

test('sending the same operation five times, even at once, makes one record', async () => {
  const one = capture();
  const answers = [await push([one]), ...(await Promise.all([1, 2, 3].map(() => push([one])))), await push([{ ...one, payload: Object.fromEntries(Object.entries(one.payload).reverse()) }])];
  for (const answer of answers) expect(answer).toEqual({ status: 200, body: { results: [{ id: one.id, status: 'applied', record: { id: (one.payload as { id: string }).id, version: 1 } }] } });
  expect([await count('quotes'), await count('sync_operations'), await count('audit_log')]).toEqual([1, 1, 1]);
  const [saved] = await run(sql`select user_id, device_id, type, created_at < now() + interval '1 hour' as server_clock, (select created_at < now() + interval '1 hour' from quotes) as quote_clock from sync_operations`);
  expect(saved).toEqual({ user_id: user, device_id: 'phone', type: 'quote.upsert', server_clock: true, quote_clock: true });
  const other = (await push([{ ...one, payload: { ...one.payload, project_name: 'Otra' } }])).body.results[0];
  expect([other.status, other.error.code, await count('quotes')]).toEqual(['rejected', 'IDEMPOTENCY_CONFLICT', 1]);
});

test('a refusal keeps its reason, and stops only what depends on it', async () => {
  const wrong = capture(draft({ project_name: '' }));
  const child = capture(draft(), { depends_on: [wrong.id] });
  const grandchild = capture(draft(), { depends_on: [child.id] });
  const free = capture();
  const { results } = (await push([wrong, child, grandchild, free])).body;
  expect(results.map(({ status }: { status: string }) => status)).toEqual(['rejected', 'blocked', 'blocked', 'applied']);
  expect(results[0].error).toEqual({ code: 'VALIDATION_FAILED', message: 'Revisa los datos de la cotización.', fields: { project_name: expect.any(String) } });
  expect((await push([wrong])).body.results[0]).toEqual(results[0]);
  // The corrected capture has a new id and keeps the one of its record.
  const fixed = capture({ ...wrong.payload, project_name: 'Casa' });
  expect(await statuses([fixed, { ...child, depends_on: [fixed.id] }, capture(draft(), { depends_on: [free.id] }), capture(draft(), { depends_on: [randomUUID()] })])).toEqual(['applied', 'applied', 'applied', 'blocked']);
  expect(await count('quotes')).toBe(4);
});

test('a conflict shows the current record and is not saved', async () => {
  const payload = draft();
  const edit = { ...payload, client_id: null, location: null, surface_m2: null, levels: null, validity_days: 30, payment_terms: null, notes: null, items: [{ ...payload.items[0], concept_id: null, category: null, quantity_is_manual: true }] };
  expect(await statuses([capture(payload), capture({ ...edit, version: 1, project_name: 'Primera' })])).toEqual(['applied', 'applied']);
  const late = capture({ ...edit, version: 1, project_name: 'Segunda' });
  expect((await push([late])).body.results).toEqual([{ id: late.id, status: 'conflict', message: expect.any(String), current: expect.objectContaining({ project_name: 'Primera', version: 2 }) }]);
  expect(await count('sync_operations')).toBe(2);
});

test('a failure before the result is saved undoes the record too, and does not stop the rest', async () => {
  const [one, other] = [capture(), capture()];
  vi.mocked(saveOperation).mockRejectedValueOnce(new Error('connection lost'));
  expect(await statuses([one, other])).toEqual(['retry', 'applied']);
  expect([await count('quotes'), await count('sync_operations')]).toEqual([1, 1]);
  expect(await statuses([one])).toEqual(['applied']);
});

test('the queue of another person, an ended access or an old app send nothing', async () => {
  const queue = Array.from({ length: 10 }, () => capture());
  const owner = user;
  await as('admin');
  expect((await push(queue, { user_id: owner })).status).toBe(403);
  expect((await push(queue, { organization_id: randomUUID() })).status).toBe(403);
  expect(await push(queue, { schema_version: 0 })).toMatchObject({ status: 426, body: { error: { code: 'APP_OUTDATED' } } });
  expect((await push(Array.from({ length: 51 }, () => capture()))).status).toBe(422);
  expect((await push([queue[0]!, queue[0]!])).status).toBe(422);
  expect((await push([queue[0]!], { user_id: user, schema_version: 2 })).body.results).toEqual([{ id: queue[0]!.id, status: 'retry' }]);
  const [first] = queue;
  expect(await statuses([first!])).toEqual(['applied']);
  await as('admin'); // somebody else of the company sends the id of that operation
  expect((await push([first!])).body.results[0].error.code).toBe('IDEMPOTENCY_CONFLICT');
  const here = company;
  company = await createCompany(db);
  await as('admin'); // and so does another company, which cannot even see it
  expect((await push([first!])).body.results[0].error.code).toBe('IDEMPOTENCY_CONFLICT');
  expect(await count('quotes')).toBe(0);
  company = here;
  await as('admin');
  await run(sql`update team_members set status = 'revoked' where user_id = ${user}`);
  expect((await push(queue)).body.error.code).toBe('MEMBERSHIP_REVOKED');
  // A phone with the queue of another account must not hear that this access ended: it would erase that queue.
  expect((await push(queue, { user_id: owner })).body.error.code).toBe('FORBIDDEN');
  expect(await count('quotes')).toBe(1);
});

test('an expense captured without a signal is saved once, with the rules of the server', async () => {
  const expense = (changes = {}) => capture({ id: randomUUID(), type: 'expense', total_cents: 1_160_00, has_invoice: true, category: 'materials', payment_method: 'cash', description: 'Cemento', occurred_on: '2026-01-18', project_id: company.project, ...changes }, { type: 'transaction.create' });
  const [good, future] = [expense(), expense({ occurred_on: '2999-01-01' })];
  const { results } = (await push([good, future])).body;
  expect(results).toMatchObject([{ status: 'applied', record: { version: 1, folio: expect.stringMatching(/^TRX-/) } }, { status: 'rejected', error: { fields: { occurred_on: 'La fecha no puede ser futura.' } } }]);
  expect((await push([good])).body.results).toEqual([results[0]]);
  expect(await run(sql`select total_cents::int as total, tax_cents::int as tax from transactions`)).toEqual([{ total: 1_160_00, tax: 160_00 }]);
  expect(await count('cost_entries')).toBe(1);
});

test('what the server cannot read or the role cannot do is refused by itself', async () => {
  expect(await statuses([capture(draft(), { type: 'constructor' }), { id: randomUUID() }, capture()])).toEqual(['rejected', 'rejected', 'applied']);
  expect(await count('sync_operations')).toBe(1); // a newer server may understand the others
  await as('resident');
  expect((await push([capture()])).body.results[0].error.code).toBe('FORBIDDEN');
});

test('a list captured without a signal is saved, and only what another person changed is a conflict', async () => {
  const [ana, project] = [randomUUID(), company.project];
  await run(sql`insert into employees (id, organization_id, created_by, name, category, daily_wage_cents) values (${ana}, ${company.id}, 'user', 'Ana', 'Fierrero', 40000)`);
  await run(sql`insert into employee_projects (id, organization_id, created_by, employee_id, project_id) values (${randomUUID()}, ${company.id}, 'user', ${ana}, ${project})`);
  const list = (day_fraction: string) => capture({ id: randomUUID(), project_id: project, date: '2026-01-26', reason: 'Cambio del mismo día.', entries: [{ employee_id: ana, version: null, day_fraction }] }, { type: 'attendance.upsert' });
  const saved = async () => (await run(sql`select day_fraction::float8 as day, version from attendance`))[0];
  const [first, second] = [list('1'), list('0.5')];
  // The second one was captured without knowing the version of the first.
  expect(await statuses([first, second])).toEqual(['applied', 'applied']);
  expect(await statuses([first])).toEqual(['applied']);
  expect(await saved()).toEqual({ day: 0.5, version: 2 });
  // From another phone of the same person nobody knows which one is the last.
  expect((await push([list('0')], { device_id: 'tablet' })).body.results[0].status).toBe('conflict');
  await as('admin');
  const [clash] = (await push([list('0')])).body.results;
  expect(clash).toMatchObject({ status: 'conflict', current: { employees: [{ employee_id: ana, saved: { day_fraction: '0.5', version: 2 } }] } });
  expect(await statuses([list('0.5')])).toEqual(['applied']); // both saw the same
  expect(await saved()).toEqual({ day: 0.5, version: 2 });
});

test('the log of a day captured by two phones keeps the entries of both, and each phone can go on', async () => {
  const activity = (description: string, id: string = randomUUID()) => ({ id, version: null as number | null, kind: 'activity', description, payload: { progress: null, location: null, result: 'advanced' } });
  const log = (fields: object) => capture({ id: randomUUID(), project_id: company.project, type: 'daily', log_date: '2026-01-26', version: null, weather: null, workers_present: null, entries: [], removed: [], ...fields }, { type: 'daily_log.upsert' });
  const saved = async () => (await run(sql`select description from daily_log_entries order by description`)).map(({ description }) => description);
  const mine = activity('Colado');
  // The second one was captured without knowing the versions of the first.
  const answers = (await push([log({ weather: 'sunny', entries: [mine] }), log({ weather: 'rainy', entries: [activity('Colado listo', mine.id)] })])).body.results;
  expect(answers.map(({ status }: { status: string }) => status)).toEqual(['applied', 'applied']);
  const { id } = answers[0].record;
  expect(answers[1].record.id).toBe(id);

  await as('admin');
  const [joined] = (await push([log({ entries: [activity('Varilla')] })], { device_id: 'tablet' })).body.results;
  expect([joined.status, joined.record.id]).toEqual(['applied', id]);
  expect(await saved()).toEqual(['Colado listo', 'Varilla']);
  const [stale] = (await push([log({ entries: [activity('Colado mal', mine.id)] })], { device_id: 'tablet' })).body.results;
  expect(stale).toMatchObject({ status: 'conflict', current: { entries: [{ description: 'Colado listo', version: 2 }, {}] } });
  const [clash] = (await push([log({ weather: 'cloudy', entries: [activity('Otra')] })], { device_id: 'tablet' })).body.results;
  expect(clash).toMatchObject({ status: 'conflict', current: { id, version: 2, weather: 'rainy' } });
  expect(await saved()).toHaveLength(2);
  await run(sql`update daily_logs set status = 'closed', closed_at = now(), closed_by = 'user'`);
  expect((await push([log({ entries: [activity('Tarde')] })])).body.results[0]).toMatchObject({ status: 'rejected', error: { code: 'DAILY_LOG_CLOSED' } });
});

test('a log is closed and clarified by its day when it joined the one of another person', async () => {
  const day = { project_id: company.project, type: 'daily', log_date: '2026-01-26' };
  const activity = { id: randomUUID(), version: null, kind: 'activity', description: 'Colado', payload: { progress: null, location: null, result: 'advanced' } };
  const log = (id: string, entries: object[]) => capture({ ...day, id, version: null, weather: 'sunny', workers_present: null, entries, removed: [] }, { type: 'daily_log.upsert' });
  const [first, mine] = [randomUUID(), randomUUID()];
  await push([log(first, [])]);
  await as('admin');
  const upsert = log(mine, [activity]);
  const close = capture({ ...day, id: mine }, { type: 'daily_log.close', depends_on: [upsert.id] });
  const note = capture({ id: randomUUID(), body: 'Llovió desde las 15:00.', log: { ...day, id: mine } }, { type: 'daily_log.note', depends_on: [close.id] });
  const { results } = (await push([upsert, close, note])).body;
  expect(results.map(({ status, record }: { status: string; record: { id: string } }) => [status, record.id])).toEqual([['applied', first], ['applied', first], ['applied', first]]);
  expect(results[1].record.folio).toMatch(/^BIT-/);
  expect((await push([close, note])).body.results).toEqual(results.slice(1));
  expect(await run(sql`select l.status, n.body from daily_logs l join daily_log_notes n on n.daily_log_id = l.id`)).toEqual([{ status: 'closed', body: 'Llovió desde las 15:00.' }]);

  await as('accountant');
  const [refused] = (await push([capture({ id: randomUUID(), body: 'Sin permiso', log: { ...day, id: first } }, { type: 'daily_log.note' })])).body.results;
  expect(refused).toMatchObject({ status: 'rejected', error: { code: 'FORBIDDEN' } });
});
