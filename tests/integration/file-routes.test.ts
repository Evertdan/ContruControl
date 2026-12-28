import { createHash, randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { GET } from '@/app/api/files/[id]/route';
import { POST as complete } from '@/app/api/files/[id]/complete/route';
import { POST } from '@/app/api/files/route';
import { makeThumbnail } from '@/core/files/application/make-thumbnail';
import { runTasks } from '@/core/tasks/application/run-tasks';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { currentIdentity } from '@/lib/server/session';
import { createCompany } from './fixtures';
import { startStorage } from './storage';

vi.mock('@/lib/server/session', () => ({ currentIdentity: vi.fn(async () => null) }));

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
let running: Awaited<ReturnType<typeof startStorage>>;
beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  running = await startStorage();
  vi.stubEnv('DATABASE_URL', url);
  for (const [name, value] of Object.entries(running.variables)) vi.stubEnv(name, value);
});
afterAll(async () => {
  running?.stop();
  await db.$client.end();
});

const post = (body: string, headers = {}) => POST(new Request('https://app.test/api/files', { method: 'POST', body, headers }));
const on = (id: string) => ({ params: Promise.resolve({ id }) });
const open = (id: string, query = '') => GET(new Request(`https://app.test/api/files/${id}${query}`), on(id));

test('without a session the three routes answer 401', async () => {
  const id = randomUUID();
  const answers = [await post('{}'), await complete(new Request('https://app.test', { method: 'POST' }), on(id)), await open(id)];
  for (const answer of answers) {
    expect(answer.status).toBe(401);
    expect(await answer.json()).toMatchObject({ error: { code: 'UNAUTHENTICATED' } });
  }
});

test('a photo goes in, gets its thumbnail and comes out through the routes', async () => {
  const company = await createCompany(db);
  await company.run((tx) => tx.execute(sql`insert into team_members (id, organization_id, created_by, user_id, email, role, status) values (${randomUUID()}, ${company.id}, 'user-1', 'user-1', 'residente@ejemplo.test', 'resident', 'active')`));
  vi.mocked(currentIdentity).mockResolvedValue({ userId: 'user-1', organizationId: company.id });

  expect((await post('{')).status).toBe(400);
  const bytes = await sharp({ create: { width: 1600, height: 800, channels: 3, background: 'orange' } }).jpeg().toBuffer();
  const file = { id: randomUUID(), name: 'obra.jpg', type: 'image/jpeg', size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
  const strange = await post(JSON.stringify(file), { 'x-account': `user-2/${company.id}` });
  expect([strange.status, (await strange.json()).error.code]).toEqual([409, 'NO_ACTIVE_ORGANIZATION']);
  const asked = await post(JSON.stringify(file), { 'x-account': `user-1/${company.id}` });
  expect(asked.status).toBe(200);
  const { upload } = await asked.json();
  expect((await fetch(upload.url, { method: upload.method, headers: upload.headers, body: new Uint8Array(bytes) })).status).toBe(200);
  const finished = await complete(new Request('https://app.test', { method: 'POST' }), on(file.id));
  expect(await finished.json()).toEqual({ id: file.id, status: 'ready' });

  const place = async (query: string) => new URL((await open(file.id, query)).headers.get('location')!).searchParams.get('response-content-disposition');
  expect([await place(''), await place('?download=true')]).toEqual([expect.stringMatching(/^inline;/), expect.stringMatching(/^attachment;/)]);
  // Before the task runs, the list shows the whole image.
  const early = await open(file.id, '?size=thumbnail');
  expect(early.status).toBe(302);
  expect(early.headers.get('cache-control')).toBe('no-store');
  expect((await sharp(await download(early)).metadata()).width).toBe(1600);

  const tasks = await runTasks(db, url, { 'file.thumbnail': (data, save) => makeThumbnail(data, save) }, { pollingIntervalSeconds: 0.5 });
  try {
    await vi.waitFor(async () => expect(await sharp(await download(await open(file.id, '?size=thumbnail'))).metadata()).toMatchObject({ width: 320, height: 160, format: 'webp' }), { timeout: 15_000, interval: 300 });
  } finally {
    await tasks.stop();
  }
  expect((await sharp(await download(await open(file.id))).metadata()).width).toBe(1600);
  expect((await open(randomUUID())).status).toBe(404);
}, 30_000);

test('a thumbnail without its file fails and saves nothing', async () => {
  const company = await createCompany(db);
  const save = vi.fn();
  await expect(makeThumbnail({ organizationId: company.id, fileId: randomUUID() }, save)).rejects.toThrow('not there');
  expect(save).not.toHaveBeenCalled();
});

const download = async (answer: Response) => Buffer.from(await (await fetch(answer.headers.get('location')!)).arrayBuffer());

test('too many files answer 429 and say when to try again', async () => {
  const company = await createCompany(db);
  await company.run((tx) => tx.execute(sql`insert into team_members (id, organization_id, created_by, user_id, email, role, status) values (${randomUUID()}, ${company.id}, 'user-2', 'user-2', 'residente@ejemplo.test', 'resident', 'active')`));
  await company.run((tx) => tx.execute(sql`insert into files (id, organization_id, created_by, storage_key, original_name, mime_type, size_bytes, sha256)
    select gen_random_uuid(), ${company.id}, 'user-2', 'uploads/' || ${company.id} || '/' || n, 'x', 'image/jpeg', 1, repeat('a', 64) from generate_series(1, 300) n`));
  vi.mocked(currentIdentity).mockResolvedValue({ userId: 'user-2', organizationId: company.id });
  const answer = await post(JSON.stringify({ id: randomUUID(), name: 'obra.jpg', type: 'image/jpeg', size: 1, sha256: 'a'.repeat(64) }));
  expect(answer.status).toBe(429);
  expect(answer.headers.get('retry-after')).toBe('600');
});
