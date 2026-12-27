import { createHash, randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import sharp from 'sharp';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { completeUpload, openFile, requestUpload } from '@/core/files/application/files';
import type { Role } from '@/core/shared/permissions';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { createCompany } from './fixtures';
import { startStorage } from './storage';

const db = createDatabase(process.env.INTEGRATION_DATABASE_URL!);
let running: Awaited<ReturnType<typeof startStorage>>;
beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  running = await startStorage();
});
afterAll(async () => {
  running?.stop();
  await db.$client.end();
});

type Company = Awaited<ReturnType<typeof createCompany>>;
const services = () => ({ db, storage: running.storage });
const person = (company: Company, userId = 'resident-1', role: Role = 'resident', projectIds = [company.project]) => ({ userId, organizationId: company.id, memberId: randomUUID(), role, projectIds });
const photo = (width = 40, height = 30) => sharp({ create: { width, height, channels: 3, background: 'orange' } }).jpeg();
const describe = (bytes: Buffer, type = 'image/jpeg') => ({ id: randomUUID(), name: 'Ticket de Cemento "50%".jpg', type, size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') });
const put = (url: string, bytes: Buffer, type = 'image/jpeg') => fetch(url, { method: 'PUT', body: new Uint8Array(bytes), headers: { 'content-type': type } });
const row = async (company: Company, id: string) => (await company.run((tx) => tx.execute(sql`select status, width, height, storage_key from files where id = ${id}`))).rows[0];
const code = (work: Promise<unknown>) => work.then(() => 'none', (error) => error.code);

async function upload(company: Company, bytes: Buffer, who = person(company), type = 'image/jpeg') {
  const file = describe(bytes, type);
  const { upload: target } = await requestUpload(services(), who, file);
  expect((await put(target!.url, bytes, type)).status).toBe(200);
  return { ...file, url: target!.url, complete: () => completeUpload(services(), who, file.id) };
}

test('a photo is uploaded, checked and opened with an address that ends', async () => {
  const company = await createCompany(db);
  const bytes = await photo().toBuffer();
  const file = await upload(company, bytes);
  expect(await code(openFile(services(), person(company), file.id))).toBe('NOT_FOUND');
  await file.complete();
  expect(await row(company, file.id)).toMatchObject({ status: 'ready', width: 40, height: 30 });
  const tasks = await company.run((tx) => tx.execute(sql`select data from pgboss.job where data->>'fileId' = ${file.id}`));
  expect(tasks.rows).toEqual([{ data: { organizationId: company.id, fileId: file.id } }]);

  const link = await openFile(services(), person(company), file.id);
  expect(new URL(link).searchParams.get('X-Amz-Expires')).toBe('300');
  const answer = await fetch(link);
  expect(Buffer.from(await answer.arrayBuffer()).equals(bytes)).toBe(true);
});

test('what is uploaded after the check does not replace the checked file', async () => {
  const company = await createCompany(db);
  const bytes = await photo().toBuffer();
  const file = await upload(company, bytes);
  await file.complete();
  const other = Buffer.from(bytes).fill(0);
  expect((await put(file.url, other)).status).toBe(200);
  await file.complete();
  const answer = await fetch(await openFile(services(), person(company), file.id));
  expect(Buffer.from(await answer.arrayBuffer()).equals(bytes)).toBe(true);
});

test.each<[string, () => Promise<Buffer>, string, string?]>([
  ['another content', async () => Buffer.from(await photo().toBuffer()).fill(1), 'incompleto o distinto', 'wrong hash'],
  ['a page that says it is a photo', async () => Buffer.from('<html><script>alert(1)</script></html>'), 'no corresponde'],
  ['a damaged photo', async () => Buffer.from('\xff\xd8\xff damaged', 'latin1'), 'está dañada'],
  ['a photo that is too big', () => photo(1601, 10).toBuffer(), 'más de 1600'],
  ['a photo that was cut off', async () => {
    const whole = await photo(400, 400).toBuffer();
    return whole.subarray(0, whole.length / 2);
  }, 'está dañada'],
  ['a photo with hidden XMP', () => photo().withXmp('<x:xmpmeta xmlns:x="adobe:ns:meta/"/>').toBuffer(), 'datos ocultos'],
  ['a photo that says where it was taken', () => photo().withExif({ IFD3: { GPSLatitudeRef: 'N' } }).toBuffer(), 'datos ocultos'],
])('it rejects %s and lets the person try again', async (_name, content, message, hash) => {
  const company = await createCompany(db);
  const bytes = await content();
  const file = describe(bytes);
  if (hash) file.sha256 = 'a'.repeat(64);
  const { upload: target } = await requestUpload(services(), person(company), file);
  await put(target!.url, bytes);
  await expect(completeUpload(services(), person(company), file.id)).rejects.toMatchObject({ code: 'VALIDATION_FAILED', message: expect.stringContaining(message) });
  expect(await row(company, file.id)).toMatchObject({ status: 'failed' });
  expect(await requestUpload(services(), person(company), file)).toMatchObject({ status: 'pending' });
});

test('an interrupted upload can go on, and the limits depend on the type', async () => {
  const company = await createCompany(db);
  const file = describe(await photo().toBuffer());
  await requestUpload(services(), person(company), file);
  await expect(completeUpload(services(), person(company), file.id)).rejects.toMatchObject({ message: 'El archivo no se terminó de subir.' });
  expect(await requestUpload(services(), person(company), file)).toMatchObject({ status: 'pending' });
  expect(await code(requestUpload(services(), person(company), { ...file, size: 5 }))).toBe('IDEMPOTENCY_CONFLICT');
  expect(await code(requestUpload(services(), person(company), { ...file, name: 'otro.jpg' }))).toBe('IDEMPOTENCY_CONFLICT');
  expect(await code(requestUpload(services(), person(company), { ...file, latitude: 19.04 }))).toBe('IDEMPOTENCY_CONFLICT');
  expect(await code(requestUpload(services(), person(company, 'other'), file))).toBe('IDEMPOTENCY_CONFLICT');
  const big = { id: randomUUID(), size: 2 * 1024 * 1024 };
  expect(await code(requestUpload(services(), person(company), { ...file, ...big }))).toBe('VALIDATION_FAILED');
  expect(await code(requestUpload(services(), person(company), { ...file, ...big, type: 'application/pdf' }))).toBe('none');
  expect(await code(requestUpload(services(), person(company), { ...file, id: randomUUID(), type: 'image/svg+xml' }))).toBe('VALIDATION_FAILED');
});

test('only who can see the record opens its file', async () => {
  const [company, other] = [await createCompany(db), await createCompany(db)];
  const file = await upload(company, await photo().toBuffer());
  await file.complete();
  const open = (who: ReturnType<typeof person>) => code(openFile(services(), who, file.id));
  expect(await open(person(company))).toBe('none');
  expect(await open(person(company, 'admin-1', 'admin'))).toBe('NOT_FOUND'); // not linked yet
  expect(await code(completeUpload(services(), person(company, 'admin-1', 'admin'), file.id))).toBe('NOT_FOUND');

  const log = randomUUID();
  await company.run(async (tx) => {
    await tx.execute(sql`insert into daily_logs (id, organization_id, created_by, project_id, log_date, weather) values (${log}, ${company.id}, 'resident-1', ${company.project}, '2026-01-05', 'sunny')`);
    await tx.execute(sql`insert into file_links (id, organization_id, created_by, file_id, entity_type, entity_id) values (${randomUUID()}, ${company.id}, 'resident-1', ${file.id}, 'daily_log', ${log})`);
  });
  expect(await open(person(company, 'admin-1', 'admin'))).toBe('none');
  expect(await open(person(company, 'resident-2'))).toBe('none');
  expect(await open(person(company, 'resident-1', 'resident', []))).toBe('NOT_FOUND');
  expect(await open(person(company, 'accountant-1', 'accountant'))).toBe('NOT_FOUND');
  expect(await open(person(other, 'admin-2', 'admin'))).toBe('NOT_FOUND');
});

test.each([
  ['application/pdf', '%PDF-1.7 factura'],
  ['application/xml', '<?xml version="1.0"?><factura/>'],
])('a document %s is downloaded, without a thumbnail', async (type, content) => {
  const company = await createCompany(db);
  const file = await upload(company, Buffer.from(content), person(company), type);
  expect(await file.complete()).toEqual({ id: file.id, status: 'ready' });
  expect(await row(company, file.id)).toMatchObject({ status: 'ready', width: null });
  expect((await company.run((tx) => tx.execute(sql`select 1 from pgboss.job where data->>'fileId' = ${file.id}`))).rows).toEqual([]);
  const answer = await fetch(await openFile(services(), person(company), file.id));
  expect(await answer.text()).toBe(content);
  expect(answer.headers.get('content-disposition')).toMatch(/^attachment/);
});

test('the receipt of an income is hidden from the resident; that of an expense, from other residents', async () => {
  const company = await createCompany(db);
  const attach = async (type: 'income' | 'expense') => {
    const file = await upload(company, await photo().toBuffer());
    await file.complete();
    const id = randomUUID();
    await company.run(async (tx) => {
      await tx.execute(sql`insert into transactions (id, organization_id, created_by, project_id, type, category, description, occurred_on, subtotal_cents, total_cents, payment_method) values (${id}, ${company.id}, 'resident-1', ${company.project}, ${type}, 'materials', 'Cemento', '2026-01-05', 100, 100, 'cash')`);
      await tx.execute(sql`insert into file_links (id, organization_id, created_by, file_id, entity_type, entity_id) values (${randomUUID()}, ${company.id}, 'resident-1', ${file.id}, 'transaction', ${id})`);
    });
    return (who: ReturnType<typeof person>) => code(openFile(services(), who, file.id));
  };
  const [income, expense] = [await attach('income'), await attach('expense')];
  expect(await income(person(company, 'accountant-1', 'accountant'))).toBe('none');
  expect(await income(person(company))).toBe('NOT_FOUND');
  expect(await expense(person(company))).toBe('none');
  expect(await expense(person(company, 'resident-2'))).toBe('NOT_FOUND');
});

test('cleaning up may fail without changing the answer, and a strange id is not found', async () => {
  const company = await createCompany(db);
  const file = await upload(company, await photo().toBuffer());
  const storage = { ...running.storage, remove: () => Promise.reject(new Error('storage is down')) };
  expect(await completeUpload({ db, storage }, person(company), file.id)).toEqual({ id: file.id, status: 'ready' });
  expect(await code(completeUpload(services(), person(company), 'x'))).toBe('NOT_FOUND');
  expect(await code(openFile(services(), person(company), "' or 1=1"))).toBe('NOT_FOUND');
});
