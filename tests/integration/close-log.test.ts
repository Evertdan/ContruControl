import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { POST as CLOSE } from '@/app/api/daily-logs/[id]/close/route';
import { POST as NOTE } from '@/app/api/daily-logs/[id]/notes/route';
import { PATCH } from '@/app/api/daily-logs/[id]/route';
import { POST } from '@/app/api/daily-logs/route';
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
beforeEach(async () => {
  company = await createCompany(db);
  await as('resident');
});
afterAll(() => db.$client.end());

const as = async (role: Role, projects: string[] = [company.project]) => {
  vi.mocked(currentIdentity).mockResolvedValue(await signIn(company, role, projects));
  await run(sql`update team_members set name = 'Luis Hernández'`);
};
const run = async (query: ReturnType<typeof sql>) => (await company.run((tx) => tx.execute(query))).rows;
const answerOf = async (answer: Response) => ({ status: answer.status, body: await answer.json() });
const asked = (body: object = {}) => new Request('https://app.test/', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const context = (id: string) => ({ params: Promise.resolve({ id }) });
const activity = () => ({ id: randomUUID(), kind: 'activity', description: 'Colado de losa', payload: { progress: '0.5', location: 'Zona A', result: 'advanced' } });
const save = async (entries: object[] = [activity()]) => (await answerOf(await POST(asked({ id: randomUUID(), project_id: company.project, log_date: '2026-01-26', weather: 'rainy', entries })))).body;
const close = async (id: string) => answerOf(await CLOSE(asked(), context(id)));
const note = async (id: string, body: string, noteId: string = randomUUID()) => answerOf(await NOTE(asked({ id: noteId, body }), context(id)));

test('closing keeps who did it, the time of the server and a folio, once', async () => {
  const log = await save();
  const start = Date.now();
  const both = await Promise.all([close(log.id), close(log.id)]);
  expect(both.map(({ status }) => status)).toEqual([200, 200]);
  expect(both[0].body).toEqual(both[1].body);
  const { body } = both[0];
  expect(body).toMatchObject({ status: 'closed', closer: 'Luis Hernández', notes: [] });
  expect(body.folio).toMatch(/^BIT-\d{4}-0001$/);
  expect(Math.abs(Date.parse(body.closed_at) - start)).toBeLessThan(60_000);
  expect(await run(sql`select summary from audit_log where action = 'daily_log.close'`)).toEqual([{ summary: `Cerró la bitácora ${body.folio} del 26 ene 2026.` }]);
  const late = await answerOf(await PATCH(asked({ entries: [activity()] }), context(log.id)));
  expect([late.status, late.body.error.code]).toEqual([409, 'DAILY_LOG_CLOSED']);
});

test('a log without an activity or an incident stays open', async () => {
  const log = await save([{ id: randomUUID(), kind: 'decision', description: 'Cambio de proveedor', payload: {} }]);
  const refused = await close(log.id);
  expect([refused.status, refused.body.error.message]).toEqual([422, 'Agrega al menos una actividad o un incidente antes de cerrar.']);
  await PATCH(asked({ entries: [{ id: randomUUID(), kind: 'incident', description: 'Falla en bomba', payload: { type: 'technical', resolved: false } }] }), context(log.id));
  expect((await close(log.id)).status).toBe(200);
});

test('a closed log is clarified with notes that keep their author and nobody changes', async () => {
  const log = await save();
  const early = await note(log.id, 'Antes de cerrar');
  expect([early.status, early.body.error.code]).toEqual([409, 'INVALID_TRANSITION']);
  const closed = (await close(log.id)).body;
  const id = randomUUID();
  const text = 'El equipo rentado llegó a las 11:30, no a las 10:00.';
  const first = await note(log.id, text, id);
  expect([first.status, first.body.version, first.body.notes]).toEqual([201, closed.version, [{ id, body: text, created_by: expect.any(String), author: 'Luis Hernández', created_at: expect.any(String) }]]);
  // The answer was lost and the phone sends it again.
  expect((await note(log.id, text, id)).status).toBe(200);
  expect((await note(log.id, 'Otro texto', id)).body.error.code).toBe('IDEMPOTENCY_CONFLICT');
  expect((await note(log.id, ' a ')).status).toBe(422);
  for (const change of [sql`update daily_log_notes set body = 'x'`, sql`delete from daily_log_notes`]) await expect(run(change)).rejects.toThrow();
  expect(await run(sql`select body from daily_log_notes`)).toEqual([{ body: text }]);
  expect(await run(sql`select summary from audit_log where summary like '%nota%'`)).toEqual([{ summary: `Agregó una nota aclaratoria a la bitácora ${closed.folio}.` }]);
});

test('only who works in the project closes or clarifies its logs', async () => {
  const log = await save();
  await as('resident', []);
  expect([(await close(log.id)).status, (await note(log.id, 'Una nota')).status]).toEqual([404, 404]);
  await as('accountant');
  expect([(await close(log.id)).status, (await note(log.id, 'Una nota')).status]).toEqual([403, 403]);
  expect(await run(sql`select status from daily_logs`)).toEqual([{ status: 'draft' }]);
});

test('the photos of a closed log are as locked as its entries', async () => {
  const log = await save();
  const [file, other] = [randomUUID(), randomUUID()];
  for (const id of [file, other]) await run(sql`insert into files (id, organization_id, created_by, storage_key, original_name, mime_type, size_bytes, sha256, status) values (${id}, ${company.id}, 'user', ${id}, 'obra.jpg', 'image/jpeg', 10, ${'a'.repeat(64)}, 'pending')`);
  const link = (id: string, type = 'daily_log') => run(sql`insert into file_links (id, organization_id, created_by, file_id, entity_type, entity_id) values (${randomUUID()}, ${company.id}, 'user', ${id}, ${type}, ${log.id})`);
  await link(file);
  await close(log.id);
  const reason = (work: Promise<unknown>) => work.then(() => 'none', (error) => error.cause?.message ?? error.message);
  for (const work of [() => link(other), () => run(sql`delete from file_links where file_id = ${file}`), () => run(sql`update file_links set entity_id = ${randomUUID()} where file_id = ${file}`)]) expect(await reason(work())).toBe('DAILY_LOG_CLOSED');
  for (const change of [sql`captured_at = now()`, sql`latitude = 1`, sql`original_name = 'otra.jpg'`, sql`sha256 = ${'b'.repeat(64)}`]) expect(await reason(run(sql`update files set ${change} where id = ${file}`))).toBe('FILE_IS_EVIDENCE');
  // The photo that was on its way arrives, and other records keep their files.
  expect(await reason(run(sql`update files set status = 'ready' where id = ${file}`))).toBe('none');
  expect(await reason(run(sql`update files set storage_key = 'otra' where id = ${file}`))).toBe('FILE_IS_EVIDENCE');
  expect(await reason(link(other, 'transaction'))).toBe('none');
});
