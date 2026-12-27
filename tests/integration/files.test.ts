import { createHash, randomUUID } from 'node:crypto';
import { crc32 } from 'node:zlib';
import { sql } from 'drizzle-orm';
import sharp from 'sharp';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { getLog } from '@/core/daily-logs/application/daily-logs';
import { completeUpload, openFile, requestUpload } from '@/core/files/application/files';
import { getMovement } from '@/core/finance/application/expenses';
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

/** Adds a text to a PNG, right before its end. */
function withText(png: Buffer, text: string) {
  const content = Buffer.from(`tEXt${text}`, 'latin1');
  const [length, sum] = [Buffer.alloc(4), Buffer.alloc(4)];
  length.writeUInt32BE(content.length - 4);
  sum.writeUInt32BE(crc32(content));
  return Buffer.concat([png.subarray(0, -12), length, content, sum, png.subarray(-12)]);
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

test.each<[string, () => Promise<Buffer>, string, string?, string?]>([
  ['another content', async () => Buffer.from(await photo().toBuffer()).fill(1), 'incompleto o distinto', 'wrong hash'],
  ['a page that says it is a photo', async () => Buffer.from('<html><script>alert(1)</script></html>'), 'no corresponde'],
  ['a damaged photo', async () => Buffer.from('\xff\xd8\xff damaged', 'latin1'), 'está dañada'],
  ['a photo that is too big', () => photo(1601, 10).toBuffer(), 'más de 1600'],
  ['a photo that was cut off', async () => {
    const whole = await photo(400, 400).toBuffer();
    return whole.subarray(0, whole.length / 2);
  }, 'está dañada'],
  ['a photo with hidden XMP', () => photo().withXmp('<x:xmpmeta xmlns:x="adobe:ns:meta/"/>').toBuffer(), 'datos ocultos'],
  ['a photo with its place in a text of the PNG', () => sharp({ create: { width: 4, height: 4, channels: 3, background: 'red' } }).png().toBuffer().then((png) => withText(png, 'Location\0GPS 19.04,-98.20')), 'datos ocultos', undefined, 'image/png'],
  ['a photo that says where it was taken', () => photo().withExif({ IFD3: { GPSLatitudeRef: 'N' } }).toBuffer(), 'datos ocultos'],
])('it rejects %s and lets the person try again', async (_name, content, message, hash, type) => {
  const company = await createCompany(db);
  const bytes = await content();
  const file = describe(bytes, type);
  if (hash) file.sha256 = 'a'.repeat(64);
  const { upload: target } = await requestUpload(services(), person(company), file);
  await put(target!.url, bytes, type);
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

test('an id in capital letters is the same file', async () => {
  const company = await createCompany(db);
  const bytes = await photo().toBuffer();
  const file = describe(bytes);
  const { id, upload: target } = await requestUpload(services(), person(company), { ...file, id: file.id.toUpperCase() });
  expect(id).toBe(file.id);
  // Unchecked files live apart, in the bucket that keeps no versions.
  expect(target!.url).toContain('/files-uploads/uploads/');
  await put(target!.url, bytes);
  expect(await completeUpload(services(), person(company), file.id)).toMatchObject({ status: 'ready' });
});

test('nobody asks for more than 300 files in an hour', async () => {
  const company = await createCompany(db);
  await company.run((tx) => tx.execute(sql`insert into files (id, organization_id, created_by, storage_key, original_name, mime_type, size_bytes, sha256)
    select gen_random_uuid(), ${company.id}, 'resident-1', 'uploads/' || ${company.id} || '/' || n, 'x', 'image/jpeg', 1, repeat('a', 64) from generate_series(1, 299) n`));
  const file = describe(await photo().toBuffer());
  // Two at the same time: only one fits.
  const last = [describe(await photo().toBuffer()), describe(await photo().toBuffer())];
  const answers = await Promise.all(last.map((each) => code(requestUpload(services(), person(company), each))));
  expect(answers.toSorted()).toEqual(['RATE_LIMITED', 'none']);
  // An interrupted upload can still go on.
  expect(await code(requestUpload(services(), person(company), last[answers.indexOf('none')]!))).toBe('none');
  expect(await code(requestUpload(services(), person(company), file))).toBe('RATE_LIMITED');
  expect(await row(company, file.id)).toBeUndefined();
  expect(await code(requestUpload(services(), person(company, 'resident-2'), file))).toBe('none');
});

test('a receipt belongs to its movement since it is asked for, and also to the copy that corrects it', async () => {
  const company = await createCompany(db);
  const [expense, income, copy] = [randomUUID(), randomUUID(), randomUUID()];
  const add = (id: string, type: string, by: string, replaces: string | null = null) => company.run((tx) => tx.execute(sql`
    insert into transactions (id, organization_id, created_by, folio, project_id, type, category, description, occurred_on, subtotal_cents, total_cents, payment_method, status, replaces_id)
    values (${id}, ${company.id}, ${by}, ${id}, ${company.project}, ${type}, 'other', 'Cemento', '2026-01-05', 100, 100, 'cash', 'approved', ${replaces})`));
  await add(expense, 'expense', 'resident-1');
  await add(income, 'income', 'admin-1');
  await add(copy, 'expense', 'resident-1', expense);
  const bytes = await photo().toBuffer();
  const file = describe(bytes);
  const ask = (who: ReturnType<typeof person>, transaction_id = expense, one = file) => requestUpload(services(), who, { ...one, transaction_id });
  const admin = person(company, 'admin-1', 'admin');
  const filesOf = async (id: string, who = admin) => (await getMovement(who, id, db)).files;

  const { upload: target } = await ask(person(company));
  await ask(person(company));
  const shown = { id: file.id, name: file.name, type: 'image/jpeg', size: bytes.length };
  expect(await filesOf(expense)).toEqual([{ ...shown, status: 'pending', width: null, height: null }]);
  await put(target!.url, bytes);
  await completeUpload(services(), person(company), file.id);
  for (const id of [expense, copy]) expect(await filesOf(id)).toEqual([{ ...shown, status: 'ready', width: 40, height: 30 }]);
  const { rows } = await company.run((tx) => tx.execute(sql`select entity_id, summary from audit_log where entity_type = 'expense'`));
  expect(rows).toEqual([{ entity_id: expense, summary: `Agregó un comprobante a ${expense}: Cemento.` }]);

  expect(await code(openFile(services(), admin, file.id))).toBe('none');
  expect(await code(openFile(services(), person(company, 'resident-2'), file.id))).toBe('NOT_FOUND');
  const other = await createCompany(db);
  const refused = async (who: ReturnType<typeof person>, id = expense) => {
    const one = describe(bytes);
    const answer = await code(ask(who, id, one));
    expect((await company.run((tx) => tx.execute(sql`select 1 from files where id = ${one.id}`))).rows).toEqual([]);
    return answer;
  };
  expect(await refused(person(company, 'manager-1', 'manager'))).toBe('FORBIDDEN');
  expect(await refused(person(company, 'resident-2'))).toBe('NOT_FOUND');
  expect(await refused(person(company), income)).toBe('NOT_FOUND');
  expect(await refused(person(other, 'admin-2', 'admin'))).toBe('NOT_FOUND');
  expect(await code(ask(person(company, 'accountant-1', 'accountant', []), income, describe(bytes)))).toBe('none');
});

test('up to 20 photos belong to a log until it is closed, with the place and time that the person allowed', async () => {
  const company = await createCompany(db);
  const log = randomUUID();
  const run = (query: ReturnType<typeof sql>) => company.run((tx) => tx.execute(query));
  await run(sql`insert into daily_logs (id, organization_id, created_by, project_id, log_date, weather) values (${log}, ${company.id}, 'resident-1', ${company.project}, '2026-01-27', 'sunny')`);
  const bytes = await photo().toBuffer();
  const ask = (who = person(company), one: object = describe(bytes)) => requestUpload(services(), who, { ...one, daily_log_id: log });
  const first = { ...describe(bytes), captured_at: '2026-01-27T16:00:00Z', latitude: 19.043211, longitude: -98.198765 };
  const { upload: target } = await ask(person(company), first);
  await put(target!.url, bytes);
  await completeUpload(services(), person(company), first.id);
  // Everyone in the project adds photos and sees the ones of the rest.
  await ask(person(company, 'resident-2'));
  const { photos } = await getLog(person(company, 'resident-2'), log, db);
  expect(photos).toMatchObject([{ id: first.id, status: 'ready', created_by: 'resident-1', captured_at: first.captured_at, latitude: 19.043211, longitude: -98.198765 }, { status: 'pending', created_by: 'resident-2' }]);
  expect(await code(openFile(services(), person(company, 'resident-2'), first.id))).toBe('none');
  for (const who of [person(company, 'resident-3', 'resident', []), person(company, 'accountant-1', 'accountant', [])]) expect(await code(openFile(services(), who, first.id))).toBe('NOT_FOUND');
  expect([await code(ask(person(company, 'resident-3', 'resident', []))), await code(ask(person(company, 'accountant-1', 'accountant')))]).toEqual(['NOT_FOUND', 'FORBIDDEN']);

  for (let count = 2; count < 17; count++) expect(await code(ask())).toBe('none');
  // Five more at the same time, and only three fit.
  const race = await Promise.all(Array.from({ length: 5 }, () => code(ask())));
  expect(race.sort()).toEqual(['VALIDATION_FAILED', 'VALIDATION_FAILED', 'none', 'none', 'none']);
  // A photo that failed leaves its place to another one.
  await run(sql`update files set status = 'failed' where created_by = 'resident-2'`);
  expect([await code(ask()), await code(ask())]).toEqual(['none', 'VALIDATION_FAILED']);
  await run(sql`update daily_logs set status = 'closed', closed_at = now(), closed_by = 'user' where id = ${log}`);
  expect([await code(ask(person(company), first)), await code(ask())]).toEqual(['none', 'DAILY_LOG_CLOSED']);
});
