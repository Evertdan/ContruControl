import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { GET as OPEN } from '@/app/api/files/[id]/route';
import { POST } from '@/app/api/files/route';
import { GET } from '@/app/api/projects/[id]/photos/route';
import type { Role } from '@/core/shared/permissions';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { currentIdentity } from '@/lib/server/session';
import { createCompany, reason, signIn } from './fixtures';
import { startStorage } from './storage';

vi.mock('@/lib/server/session', () => ({ currentIdentity: vi.fn(async () => null) }));

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
let files: Awaited<ReturnType<typeof startStorage>>;
let company: Awaited<ReturnType<typeof createCompany>>;
let [structure, log] = ['', ''];
beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  files = await startStorage();
  for (const [name, value] of Object.entries({ DATABASE_URL: url, ...files.variables })) vi.stubEnv(name, value);
});
beforeEach(async () => {
  company = await createCompany(db);
  [structure, log] = [randomUUID(), randomUUID()];
  await run(sql`insert into budget_categories (id, organization_id, created_by, project_id, name) values (${structure}, ${company.id}, 'user', ${company.project}, 'Estructura')`);
  await run(sql`insert into daily_logs (id, organization_id, created_by, project_id, log_date, weather, workers_present) values (${log}, ${company.id}, 'user', ${company.project}, '2026-01-25', 'sunny', 6)`);
  await as('resident');
  await run(sql`update team_members set name = 'Luis Hernández'`);
});
afterAll(async () => { files?.stop(); await db.$client.end(); });

const run = async (query: ReturnType<typeof sql>) => (await company.run((tx) => tx.execute(query))).rows;
const as = async (role: Role, projects: string[] = [company.project]) => void vi.mocked(currentIdentity).mockResolvedValue(await signIn(company, role, projects));
/** Asks for the upload and, unless told otherwise, leaves the file as if it had arrived. */
async function add(details: Record<string, unknown>, status = 'ready', id: string = randomUUID()) {
  const answer = await POST(new Request('https://app.test/', { method: 'POST', body: JSON.stringify({ id, name: 'obra.jpg', type: 'image/jpeg', size: 10, sha256: 'a'.repeat(64), ...details }) }));
  await run(sql`update files set status = ${status}, width = 1600, height = 1200 where id = ${id}`);
  return { id, status: answer.status, body: await answer.json() };
}
const list = async (query: Record<string, string> = {}, project = company.project) => {
  const answer = await GET(new Request(`https://app.test/?${new URLSearchParams(query)}`), { params: Promise.resolve({ id: project }) });
  return { status: answer.status, body: await answer.json() };
};
const ids = async (query: Record<string, string>) => (await list(query)).body.data.map(({ id }: { id: string }) => id);

test('a file is of one record: a receipt never reaches the gallery, nor a photo another project', async () => {
  const [receipt, elsewhere] = [randomUUID(), randomUUID()];
  await run(sql`insert into transactions (id, organization_id, created_by, type, folio, project_id, category, description, occurred_on, subtotal_cents, tax_cents, total_cents, payment_method, status) values (${receipt}, ${company.id}, 'user', 'expense', 'MOV-2026-0001', ${company.project}, 'materials', 'Cemento', '2026-01-25', 100, 0, 100, 'cash', 'approved')`);
  await run(sql`insert into projects (id, organization_id, created_by, client_id, name, location, contract_cents, tax_rate, start_date, execution_days) select ${elsewhere}, organization_id, 'user', client_id, 'Otra obra', 'Puebla', 100, 0.16, '2026-01-05', 30 from projects`);
  await as('admin');
  for (const other of [{ project_id: company.project }, { daily_log_id: log }]) expect((await add({ transaction_id: receipt, ...other })).status).toBe(422);
  const { id, status } = await add({ transaction_id: receipt });
  expect(status).toBe(200);
  for (const other of [{ project_id: company.project }, { daily_log_id: log }]) expect((await add(other, 'ready', id)).status).toBe(409);
  expect(await ids({})).toEqual([]);
  const photo = await add({ daily_log_id: log });
  expect((await add({ project_id: elsewhere }, 'ready', photo.id)).status).toBe(409);
  expect((await add({ project_id: company.project }, 'ready', photo.id)).status).toBe(409);
  expect([(await list({}, elsewhere)).body.data, await ids({})]).toEqual([[], [photo.id]]);
});

test('a photo sent again is the same only with the same details', async () => {
  for (const place of [{ project_id: company.project }, { daily_log_id: log }]) {
    const details = { ...place, description: 'Muros', budget_category_id: structure };
    const { id } = await add(details);
    expect((await add(details, 'ready', id)).status).toBe(200);
    for (const other of [{ description: 'Losa' }, { budget_category_id: null }, { place: 'Azotea' }]) expect((await add({ ...details, ...other }, 'ready', id)).status).toBe(409);
  }
});

test('a photo of the gallery or of a log says when, who, where and its log', async () => {
  // Past midnight in UTC, still the day 25 at the site.
  const { id } = await add({ project_id: company.project, captured_at: '2026-01-26T01:10:00Z', description: 'Cimbra de losa', place: 'Segundo nivel', budget_category_id: structure });
  const ofLog = await add({ daily_log_id: log, description: 'Muros' });
  const { body } = await list();
  expect(body.categories).toEqual([{ id: structure, name: 'Estructura' }]);
  expect(body.data.find((one: { id: string }) => one.id === id)).toEqual({
    id, description: 'Cimbra de losa', place: 'Segundo nivel', latitude: null, longitude: null, budget_category_id: structure, category: 'Estructura', day: '2026-01-25', taken_at: '2026-01-26T01:10:00Z', author: 'Luis Hernández', width: 1600, height: 1200, daily_log_id: log,
  });
  // From a file that did not know its moment: the day is the one of the log.
  expect(body.data.find((one: { id: string }) => one.id === ofLog.id)).toMatchObject({ description: 'Muros', category: null, day: '2026-01-25', taken_at: null, daily_log_id: log });
  expect(await run(sql`select summary from audit_log where entity_type = 'project'`)).toEqual([{ summary: 'Agregó una foto a la obra Casa de prueba.' }]);
});

test('they are filtered by budget line and date, page by page', async () => {
  const at = (day: string, more = {}) => add({ project_id: company.project, captured_at: `${day}T18:00:00Z`, ...more });
  const [first, second, third] = [await at('2026-01-24'), await at('2026-01-26', { budget_category_id: structure }), await at('2026-01-26')];
  expect(await ids({ budget_category_id: structure })).toEqual([second.id]);
  expect(await ids({ to: '2026-01-25' })).toEqual([first.id]);
  expect((await ids({ from: '2026-01-26', to: '2026-01-26' })).sort()).toEqual([second.id, third.id].sort());
  const seen: string[] = [];
  for (let cursor: string | null = ''; cursor !== null;) {
    const { body } = await list({ limit: '1', ...(cursor && { cursor }) });
    seen.push(...body.data.map(({ id }: { id: string }) => id));
    cursor = body.next_cursor;
  }
  expect(seen).toHaveLength(3);
  expect(new Set(seen)).toEqual(new Set([first.id, second.id, third.id]));
  expect(seen[2]).toBe(first.id);
  for (const wrong of [{ from: 'ayer' }, { to: '0000-01-01' }, { budget_category_id: 'x' }]) expect((await list(wrong as unknown as Record<string, string>)).status).toBe(422);
});

test('one that has not arrived or failed is not in the gallery', async () => {
  for (const status of ['pending', 'failed']) await add({ project_id: company.project }, status);
  expect((await list()).body.data).toEqual([]);
});

test('a photo only takes a budget line of its project, and has one owner', async () => {
  const other = await createCompany(db);
  const foreign = randomUUID();
  await other.run((tx) => tx.execute(sql`insert into budget_categories (id, organization_id, created_by, project_id, name) values (${foreign}, ${other.id}, 'user', ${other.project}, 'Muros')`));
  for (const owner of [{ project_id: company.project }, { daily_log_id: log }]) expect((await add({ ...owner, budget_category_id: foreign })).body.error.message).toBe('Elige una partida de esta obra.');
  expect((await add({ project_id: company.project, daily_log_id: log })).status).toBe(422);
  expect((await add({ project_id: company.project, type: 'application/pdf' })).status).toBe(422);
  expect((await add({ description: 'Sin obra' })).status).toBe(422);
  expect(await run(sql`select 1 from files`)).toEqual([]);
  // The database refuses it too.
  expect(await reason(run(sql`insert into file_links (id, organization_id, created_by, file_id, entity_type, entity_id, budget_category_id) values (${randomUUID()}, ${company.id}, 'user', ${randomUUID()}, 'project', ${company.project}, ${foreign})`))).toContain('foreign key');
});

const open = async (id: string) => (await OPEN(new Request('https://app.test/'), { params: Promise.resolve({ id }) })).status;

test('nobody sees nor adds photos of a project that is not theirs', async () => {
  const { id } = await add({ project_id: company.project });
  await as('resident');
  expect(await open(id)).toBe(302);
  await as('resident', []);
  expect([(await list()).status, await open(id)]).toEqual([404, 404]);
  expect((await add({ project_id: company.project })).status).toBe(404);
  await as('accountant');
  expect((await list()).status).toBe(403);
  const other = await createCompany(db);
  await as('admin');
  expect((await list({}, other.project)).status).toBe(404);
  expect((await list()).body.data).toHaveLength(1);
});
