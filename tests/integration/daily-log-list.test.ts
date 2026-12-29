import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { GET } from '@/app/api/daily-logs/route';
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

const as = async (role: Role, projects: string[] = [company.project]) => vi.mocked(currentIdentity).mockResolvedValue(await signIn(company, role, projects));
const run = async (query: ReturnType<typeof sql>) => (await company.run((tx) => tx.execute(query))).rows;
async function write(date: string, entries: [kind: string, description: string][] = [], type = 'daily') {
  const id = randomUUID();
  await run(sql`insert into daily_logs (id, organization_id, created_by, project_id, type, log_date, weather, workers_present) values (${id}, ${company.id}, 'user', ${company.project}, ${type}, ${date}, 'rainy', 6)`);
  for (const [position, [kind, description]] of entries.entries()) await run(sql`insert into daily_log_entries (id, organization_id, created_by, daily_log_id, kind, description, payload, position) values (${randomUUID()}, ${company.id}, 'user', ${id}, ${kind}, ${description}, '{}', ${position})`);
  return id;
}
const list = async (query: Record<string, string> = {}) => {
  const answer = await GET(new Request(`https://app.test/?${new URLSearchParams({ project_id: company.project, ...query })}`));
  return { status: answer.status, body: await answer.json() };
};
const dates = (body: { data: { log_date: string }[] }) => body.data.map(({ log_date }) => log_date);

test('the logs of a project go from the latest, with what happened and their photos', async () => {
  await write('2026-01-24');
  const id = await write('2026-01-26', [['activity', 'Instalación eléctrica'], ['material', 'Cemento'], ['activity', 'Colado de losa'], ['incident', 'Falla en bomba']]);
  const files = [randomUUID(), randomUUID(), randomUUID()];
  for (const [place, status] of ['ready', 'pending', 'failed'].entries()) {
    const file = files[place]!;
    await run(sql`insert into files (id, organization_id, created_by, storage_key, original_name, mime_type, size_bytes, sha256, status) values (${file}, ${company.id}, 'user', ${file}, 'obra.jpg', 'image/jpeg', 10, ${'a'.repeat(64)}, ${status})`);
    await run(sql`insert into file_links (id, organization_id, created_by, file_id, entity_type, entity_id) values (${randomUUID()}, ${company.id}, 'user', ${file}, 'daily_log', ${id})`);
  }
  const { body } = await list();
  expect(dates(body)).toEqual(['2026-01-26', '2026-01-24']);
  expect(body.data[0]).toEqual({ id, project_id: company.project, type: 'daily', log_date: '2026-01-26', weather: 'rainy', workers_present: 6, status: 'draft', folio: null, activities: ['Instalación eléctrica', 'Colado de losa'], incidents: ['Falla en bomba'], photos: 2, photo_id: files[0] });
  expect(body.data[1].photo_id).toBeNull();
});

test('it filters by date and type, and continues page by page', async () => {
  for (const date of ['2026-01-24', '2026-01-25', '2026-01-26']) await write(date);
  await write('2026-01-25', [], 'visit');
  expect(dates((await list({ from: '2026-01-25', to: '2026-01-25' })).body)).toEqual(['2026-01-25', '2026-01-25']);
  expect(dates((await list({ type: 'visit' })).body)).toEqual(['2026-01-25']);
  const seen: string[] = [];
  for (let cursor: string | null = ''; cursor !== null;) {
    const { body } = await list({ limit: '1', ...(cursor && { cursor }) });
    seen.push(...body.data.map(({ id }: { id: string }) => id));
    cursor = body.next_cursor;
  }
  expect([seen.length, new Set(seen).size]).toEqual([4, 4]);
  const strange = Buffer.from(JSON.stringify(['ayer', randomUUID()])).toString('base64url');
  expect((await list({ cursor: strange })).status).toBe(200);
  for (const wrong of [{ from: 'ayer' }, { to: '0000-01-01' }, { type: 'otra' }, { project_id: 'x' }]) expect((await list(wrong as unknown as Record<string, string>)).status).toBe(422);
});

test('an active project says when nobody has started the log of today', async () => {
  expect((await list()).body.is_today_missing).toBe(true);
  const [row] = await run(sql`select (now() at time zone timezone)::date::text as today from organizations where id = ${company.id}`);
  await write(row!.today as string, [], 'visit');
  expect((await list()).body.is_today_missing).toBe(true);
  await write(row!.today as string);
  expect((await list()).body.is_today_missing).toBe(false);
  await run(sql`delete from daily_logs`);
  await run(sql`update projects set status = 'suspended', status_changed_at = now(), status_reason = 'Lluvia'`);
  expect((await list()).body.is_today_missing).toBe(false);
});

test('nobody reads the logs of a project that is not theirs', async () => {
  await write('2026-01-26');
  await as('resident', []);
  expect((await list()).status).toBe(404);
  await as('accountant');
  expect((await list()).status).toBe(403);
  const other = await createCompany(db);
  await as('admin');
  expect((await list({ project_id: other.project })).status).toBe(404);
});
