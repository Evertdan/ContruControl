import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import sharp from 'sharp';
import { extractImages, extractText, getMeta } from 'unpdf';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { GET as getPublic } from '@/app/api/public/quotes/[token]/pdf/route';
import { GET } from '@/app/api/quotes/[id]/pdf/route';
import { getPublicQuote } from '@/core/quotes/application/public-quote';
import { makeQuotePdf } from '@/core/quotes/application/quote-pdf';
import { shareQuote } from '@/core/quotes/application/share';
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
  await as('admin');
  await run(sql`insert into quotes (id, organization_id, created_by, client_id, project_name, cost_cents, items_cents, subtotal_cents, tax_rate, tax_cents, total_cents)
    select ${id}, ${company.id}, 'user', id, 'Casa del lago', 73511, 98700, 98700, 0.16, 15792, 114492 from clients limit 1`);
  await run(sql`insert into quote_items (id, organization_id, created_by, quote_id, name, unit, quantity, unit_cost_cents, unit_price_cents, total_cents, position) values (${randomUUID()}, ${company.id}, 'user', ${id}, 'Muro', 'm²', 1, 73511, 98700, 98700, 0)`);
});
afterAll(async () => { files?.stop(); await db.$client.end(); });

const run = (query: ReturnType<typeof sql>) => company.run((tx) => tx.execute(query));
const as = async (role: Role, where = company) => void vi.mocked(currentIdentity).mockResolvedValue(await signIn(where, role));
const ask = async (quoteId = id) => {
  const answer = await GET(new Request('https://app.test/'), { params: Promise.resolve({ id: quoteId }) });
  return { status: answer.status, place: (await answer.json()).url as string, retry: answer.headers.get('retry-after'), cache: answer.headers.get('cache-control') };
};
const tasks = async () => (await db.execute(sql`select data from pgboss.job where name = 'quote.pdf' and data->>'quoteId' = ${id}`)).rows;
const make = () => makeQuotePdf({ organizationId: company.id, quoteId: id });
const open = async () => {
  const answer = await fetch((await ask()).place);
  const bytes = new Uint8Array(await answer.arrayBuffer());
  return { headers: answer.headers, bytes, text: (await extractText(bytes.slice(), { mergePages: true })).text.replace(/\s+/g, ' ') };
};

test('the server draws it in the background, asked once however many times the screen asks', async () => {
  expect(await ask()).toEqual({ status: 202, place: undefined, retry: '2', cache: 'no-store' });
  // As if the slot of the queue had just changed.
  await db.execute(sql`update pgboss.job set singleton_on = singleton_on - interval '30 seconds' where name = 'quote.pdf' and data->>'quoteId' = ${id}`);
  await ask();
  expect(await tasks()).toEqual([{ data: { organizationId: company.id, quoteId: id } }]);
  await make();
  expect(await ask(id.toUpperCase())).toMatchObject({ status: 200, cache: 'no-store' });
  const { headers, text } = await open();
  expect(headers.get('content-type')).toBe('application/pdf');
  expect(headers.get('content-disposition')).toContain('attachment; filename*=UTF-8\'\'Borrador%20Casa%20del%20lago.pdf');
  for (const part of ['Constructora ficticia', 'Borrador', 'Muro m² 1 $987.00 $987.00', 'Total $1,144.92']) expect(text).toContain(part);
  // It gives no folio, as guide 05 says.
  expect((await run(sql`select folio from quotes where id = ${id}`)).rows).toEqual([{ folio: null }]);
});

test('a change in the quote, the client or the company draws another one', async () => {
  let asked = 0;
  await make();
  for (const change of [sql`update quotes set project_name = 'Casa del bosque' where id = ${id}`, sql`update clients set name = 'Otro nombre'`, sql`update organizations set rfc = 'CLO010101AB1' where id = ${company.id}`]) {
    expect((await ask()).status).toBe(200);
    await run(change);
    expect((await ask()).status).toBe(202);
    expect(await tasks()).toHaveLength((asked += 1));
    await make();
  }
  const { text } = await open();
  for (const part of ['Casa del bosque', 'Otro nombre', 'RFC: CLO010101AB1']) expect(text).toContain(part);
});

test('shows the logo of the company, and a damaged one does not stop the quote', async () => {
  const [logo, key] = [randomUUID(), `files/${company.id}/logo`];
  const image = await sharp({ create: { width: 90, height: 30, channels: 3, background: '#1C3A5E' } }).webp().toBuffer();
  await files.storage.write(key, new Uint8Array(image), 'image/webp');
  await run(sql`insert into files (id, organization_id, created_by, storage_key, original_name, mime_type, size_bytes, sha256, status) values (${logo}, ${company.id}, 'user', ${key}, 'logo.webp', 'image/webp', ${image.length}, ${'a'.repeat(64)}, 'ready')`);
  await run(sql`update organizations set logo_file_id = ${logo} where id = ${company.id}`);
  await make();
  expect(await extractImages((await open()).bytes, 1)).toMatchObject([{ width: 90, height: 30 }]);
  await run(sql`update quotes set notes = 'Otra' where id = ${id}`);
  await files.storage.write(key, new Uint8Array([1, 2, 3]), 'image/webp');
  await make();
  expect((await open()).text).toContain('Constructora ficticia');
  await files.storage.remove(key);
  await expect(make()).rejects.toThrow('logo');
});

test('only for who can read quotes, in their company', async () => {
  await make();
  for (const [role, status] of [['admin', 200], ['manager', 200], ['accountant', 200], ['resident', 403]] as const) {
    await as(role);
    expect([role, (await ask()).status]).toEqual([role, status]);
  }
  await as('admin', await createCompany(db));
  for (const unknown of [id, 'x']) expect((await ask(unknown)).status).toBe(404);
  vi.mocked(currentIdentity).mockResolvedValue(null);
  expect((await ask()).status).toBe(401);
});

test('a draft that has no client yet also has its PDF, with its own validity', async () => {
  await run(sql`update quotes set client_id = null, validity_days = 7 where id = ${id}`);
  await make();
  const { text } = await open();
  expect(text).toContain('Válida por 7 días desde que se comparta');
  expect(text).not.toContain('Preparada para');
});

test('never shows the cost, the profit or the margin', async () => {
  // Cost $735.11 and price $987.00: profit of $251.89, which is 34.27 % over the cost and 25.52 % of the price.
  await run(sql`update quotes set markup_rate = 0.342656, notes = 'Precio con materiales' where id = ${id}`);
  await make();
  const { bytes, text } = await open();
  for (const secret of ['735', '251.89', '34.', '25.5', 'osto', 'tilidad', 'argen']) expect([secret, text.includes(secret)]).toEqual([secret, false]);
  const { info } = await getMeta(bytes);
  expect(info).toMatchObject({ Title: 'Borrador · Casa del lago', Author: 'Constructora ficticia' });
  // Without the dates: their digits may have any number.
  expect(JSON.stringify({ ...info, CreationDate: '', ModDate: '' })).not.toMatch(/735|251/);
});

test('the client downloads the same PDF while the link works', async () => {
  const person = { userId: 'user', organizationId: company.id, memberId: randomUUID(), role: 'admin' as const, projectIds: [] };
  const { token } = await shareQuote(person as never, id, db);
  const get = async (value = token) => getPublic(new Request('https://app.test/', { headers: { 'x-forwarded-for': randomUUID() } }), { params: Promise.resolve({ token: value }) });
  vi.mocked(currentIdentity).mockResolvedValue(null);
  expect((await get()).status).toBe(202);
  await make();
  const answer = await get();
  expect([answer.status, answer.headers.get('cache-control')]).toEqual([200, 'no-store']);
  const { text } = await extractText(new Uint8Array(await (await fetch((await answer.json()).url)).arrayBuffer()), { mergePages: true });
  const { folio } = await getPublicQuote(token, db);
  expect(text).toContain(folio);
  expect(text).not.toContain('Borrador');
  await run(sql`update quote_share_links set revoked_at = now()`);
  for (const gone of [token, 'x', `${token}x`]) expect((await get(gone)).status).toBe(404);
});

test('the public download limits the attempts of each address', async () => {
  const get = async (address: string) => (await getPublic(new Request('https://app.test/', { headers: { 'x-forwarded-for': address } }), { params: Promise.resolve({ token: 'x' }) })).status;
  const answers = [];
  for (let i = 0; i < 61; i += 1) answers.push(await get('192.0.2.1'));
  expect([answers.at(-2), answers.at(-1), await get('192.0.2.2')]).toEqual([404, 429, 404]);
});
