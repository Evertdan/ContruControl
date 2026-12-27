import { createHash, randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import sharp from 'sharp';
import { extractImages, extractText } from 'unpdf';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { GET } from '@/app/api/daily-logs/[id]/pdf/route';
import { addNote, closeLog } from '@/core/daily-logs/application/close-log';
import { makeLogPdf } from '@/core/daily-logs/application/log-pdf';
import { completeUpload, requestUpload } from '@/core/files/application/files';
import type { Role } from '@/core/shared/permissions';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { currentIdentity } from '@/lib/server/session';
import { createCompany, signIn } from './fixtures';
import { startStorage } from './storage';

vi.mock('@/lib/server/session', () => ({ currentIdentity: vi.fn(async () => null) }));

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
let files: Awaited<ReturnType<typeof startStorage>>;
let company: Awaited<ReturnType<typeof createCompany>>;
let id: string;
beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  files = await startStorage();
  for (const [name, value] of Object.entries({ DATABASE_URL: url, ...files.variables })) vi.stubEnv(name, value);
});
beforeEach(async () => {
  company = await createCompany(db);
  id = randomUUID();
  await as('resident');
  await run(sql`insert into daily_logs (id, organization_id, created_by, project_id, log_date, weather, workers_present) values (${id}, ${company.id}, 'user', ${company.project}, '2026-01-26', 'rainy', 6)`);
  await run(sql`insert into daily_log_entries (id, organization_id, created_by, daily_log_id, kind, description, payload) values (${randomUUID()}, ${company.id}, 'user', ${id}, 'activity', 'Colado de losa', '{"progress":"0.5","location":"Zona A","result":"advanced"}')`);
});
afterAll(async () => { files?.stop(); await db.$client.end(); });

const run = (query: ReturnType<typeof sql>) => company.run((tx) => tx.execute(query));
const as = async (role: Role, projects: string[] = [company.project]) => void vi.mocked(currentIdentity).mockResolvedValue(await signIn(company, role, projects));
const person = () => ({ userId: 'resident-1', organizationId: company.id, memberId: randomUUID(), role: 'resident' as const, projectIds: [company.project] });
const ask = async () => {
  const answer = await GET(new Request('https://app.test/'), { params: Promise.resolve({ id: id.toUpperCase() }) });
  return { status: answer.status, place: (await answer.json()).url as string };
};
const make = () => makeLogPdf({ organizationId: company.id, logId: id });
const services = () => ({ db, storage: files.storage });

test('the PDF has the photos, the notes and the folio, and each change draws another one', async () => {
  expect((await ask()).status).toBe(202);
  expect((await db.execute(sql`select data from pgboss.job where name = 'daily_log.pdf' and data->>'logId' = ${id}`)).rows).toEqual([{ data: { organizationId: company.id, logId: id } }]);
  await make();
  expect((await ask()).status).toBe(200);

  const bytes = await sharp({ create: { width: 60, height: 40, channels: 3, background: 'orange' } }).jpeg().toBuffer();
  const file = { id: randomUUID(), name: 'obra.jpg', type: 'image/jpeg', size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex'), daily_log_id: id };
  const { upload } = await requestUpload(services(), person(), file);
  // One that is still arriving changes nothing on the paper.
  expect((await ask()).status).toBe(200);
  await fetch(upload!.url, { method: 'PUT', body: new Uint8Array(bytes), headers: { 'content-type': 'image/jpeg' } });
  await completeUpload(services(), person(), file.id);
  expect((await ask()).status).toBe(202);
  const { folio } = await closeLog(person(), id, db);
  await addNote(person(), id, { id: randomUUID(), body: 'El equipo llegó a las 11:30.' }, db);
  await make();
  const { status, place } = await ask();
  expect(status).toBe(200);
  const answer = await fetch(place);
  expect(answer.headers.get('content-disposition')).toContain(`${folio}%20Casa%20de%20prueba%202026-01-26.pdf`);
  const pdf = new Uint8Array(await answer.arrayBuffer());
  expect(await extractImages(pdf.slice(), 1)).toHaveLength(1);
  const { text } = await extractText(pdf, { mergePages: true });
  for (const part of [folio!, 'Colado de losa', 'El equipo llegó a las 11:30.', 'Cerrada el']) expect(text.replace(/\s+/g, ' ')).toContain(part);
});

test('only who reads the log gets its PDF, and a log only takes photos', async () => {
  await as('resident', []);
  expect((await ask()).status).toBe(404);
  await as('accountant');
  expect((await ask()).status).toBe(403);
  const pdf = { id: randomUUID(), name: 'plano.pdf', type: 'application/pdf', size: 10, sha256: 'a'.repeat(64), daily_log_id: id };
  await expect(requestUpload(services(), person(), pdf)).rejects.toMatchObject({ code: 'VALIDATION_FAILED', message: 'La bitácora solo admite fotos.' });
  await makeLogPdf({ organizationId: company.id, logId: randomUUID() });
});
