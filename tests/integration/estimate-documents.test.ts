import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import sharp from 'sharp';
import { extractText } from 'unpdf';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { GET as PDF } from '@/app/api/estimates/[id]/pdf/route';
import { POST as SIGN } from '@/app/api/estimates/[id]/signatures/route';
import { GET as FILE } from '@/app/api/files/[id]/route';
import { makeEstimatePdf } from '@/core/estimates/application/estimate-pdf';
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
  const [category, item] = [randomUUID(), randomUUID()];
  await run(sql`insert into budget_categories (id, organization_id, created_by, project_id, name) values (${category}, ${company.id}, 'user', ${company.project}, 'Obra negra')`);
  await run(sql`insert into budget_items (id, organization_id, created_by, project_id, budget_category_id, name, unit, quantity, unit_cost_cents, unit_price_cents, total_cost_cents, total_price_cents) values (${item}, ${company.id}, 'user', ${company.project}, ${category}, 'Muros', 'm²', 120, 100, 12500, 12000, 1500000)`);
  await run(sql`insert into estimates (id, organization_id, created_by, project_id, folio, status, issue_date, due_date, subtotal_cents, tax_rate, tax_cents, total_cents) values (${id}, ${company.id}, 'user', ${company.project}, 'EST-2026-001', 'draft', '2026-01-22', '2026-01-29', 1200000, 0.16, 192000, 1392000)`);
  await run(sql`insert into estimate_items (id, organization_id, created_by, estimate_id, budget_item_id, quantity, unit_price_cents, total_cents) values (gen_random_uuid(), ${company.id}, 'user', ${id}, ${item}, 96, 12500, 1200000)`);
  await run(sql`update estimates set status = 'sent' where id = ${id}`);
  await as('manager');
});
afterAll(async () => {
  await db.$client.end();
  files?.stop();
});

let user = '';
const as = async (role: Role, projects = [company.project]) => {
  const identity = await signIn(company, role, projects);
  user = identity.userId;
  vi.mocked(currentIdentity).mockResolvedValue(identity);
};
const run = async (query: ReturnType<typeof sql>) => (await company.run((tx) => tx.execute(query))).rows;
const ask = async () => { const answer = await PDF(new Request('https://app.test/'), { params: Promise.resolve({ id }) }); return { status: answer.status, url: answer.status === 200 ? ((await answer.json()).url as string) : '' }; };
const make = () => makeEstimatePdf({ organizationId: company.id, estimateId: id });
const textOf = async (place: string) => (await extractText(new Uint8Array(await (await fetch(place)).arrayBuffer()), { mergePages: true })).text;

test('the PDF is drawn once and again only when something of it changes', async () => {
  expect((await ask()).status).toBe(202);
  expect((await db.execute(sql`select data from pgboss.job where name = 'estimate.pdf' and data->>'estimateId' = ${id}`)).rows).toEqual([{ data: { organizationId: company.id, estimateId: id } }]);
  await make();
  const text = await textOf((await ask()).url);
  for (const part of ['EST-2026-001', 'Casa de prueba', 'Muros', '80 %', '96 m²', '$13,920.00']) expect(text).toContain(part);
  await run(sql`update projects set name = 'Casa nueva' where id = ${company.project}`);
  expect((await ask()).status).toBe(202);
});

test('only who sees the amounts of that project gets the PDF', async () => {
  await as('resident');
  expect((await ask()).status).toBe(403);
  await as('manager', []);
  expect((await ask()).status).toBe(404);
  await as('accountant');
  expect((await ask()).status).toBe(202);
});

/** A drawing that this person uploaded. */
const draw = async ({ type = 'image/png', status = 'ready', by = user } = {}) => {
  const file = randomUUID();
  await files.storage.write(file, new Uint8Array(await sharp({ create: { width: 300, height: 100, channels: 4, background: 'black' } }).png().toBuffer()), 'image/png');
  await run(sql`insert into files (id, organization_id, created_by, storage_key, original_name, mime_type, size_bytes, sha256, status) values (${file}, ${company.id}, ${by}, ${file}, 'firma', ${type}, 10, ${'a'.repeat(64)}, ${status})`);
  return file;
};
const send = async (body: object) => { const answer = await SIGN(new Request('https://app.test/', { method: 'POST', body: JSON.stringify(body) }), { params: Promise.resolve({ id }) }); return { status: answer.status, body: await answer.json() }; };
const versionNow = async () => (await run(sql`select version from estimates where id = ${id}`))[0]!.version;
const sign = async (party: string, signer_name: string, more = {}) => send({ version: await versionNow(), party, signer_name, signature_file_id: await draw(), ...more });

test('both parties sign with their name and time, and what was signed never changes', async () => {
  const first = { version: await versionNow(), party: 'client', signer_name: 'Juan García', signature_file_id: await draw() };
  const both = await Promise.all([send(first), send(first)]);
  expect(both.map(({ status }) => status)).toEqual([200, 200]);
  expect((await sign('contractor', 'Roberto López')).body.signatures).toMatchObject([{ party: 'client', signer_name: 'Juan García', signature_file_id: first.signature_file_id }, { party: 'contractor', signer_name: 'Roberto López' }]);
  expect(await run(sql`select count(distinct s.content_hash)::int as contents, bool_and(s.content_hash = e.content_hash) as same from estimate_signatures s join estimates e on e.id = s.estimate_id`)).toEqual([{ contents: 1, same: true }]);
  await make();
  const { url } = await ask();
  const text = await textOf(url);
  for (const part of ['Juan García', 'Roberto López', 'firmó el']) expect(text).toContain(part);
  // Neither the company, the client nor the project change what was signed.
  await run(sql`update projects set name = 'Casa nueva' where id = ${company.project}`);
  await run(sql`update organizations set name = 'Otra empresa', timezone = 'America/Tijuana' where id = ${company.id}`);
  await run(sql`update clients set name = 'Otro cliente'`);
  const later = await ask();
  expect([later.status, new URL(later.url).pathname]).toEqual([200, new URL(url).pathname]);
  for (const change of [sql`update estimates set total_cents = total_cents + 100, tax_cents = tax_cents + 100`, sql`update estimate_items set quantity = 1`, sql`update estimate_signatures set signer_name = 'Otro'`, sql`delete from estimate_signatures`, sql`update estimates set signed_content = null`]) await expect(run(change)).rejects.toMatchObject({ cause: { code: '23001' } });
});

test('it is signed once by each party, only when it was sent and as this person saw it', async () => {
  expect((await sign('client', 'Juan García', { version: 1 })).body.error.code).toBe('VERSION_CONFLICT');
  await sign('client', 'Juan García');
  expect((await sign('client', 'Otra persona')).body.error.code).toBe('INVALID_TRANSITION');
  await run(sql`update estimate_signatures set voided_at = now()`);
  await run(sql`update estimates set status = 'draft', signed_content = null, content_hash = null where id = ${id}`);
  expect((await sign('client', 'Juan García')).body.error.code).toBe('INVALID_TRANSITION');
});

test('a signature is a drawing that this person just uploaded, of nothing else', async () => {
  const used = await draw();
  await sign('client', 'Juan García', { signature_file_id: used });
  for (const signature_file_id of [used, await draw({ type: 'image/jpeg' }), await draw({ status: 'pending' }), await draw({ by: 'someone' }), randomUUID()]) expect((await sign('contractor', 'Roberto López', { signature_file_id })).body.error.fields).toHaveProperty('signature_file_id');
  expect((await sign('contractor', ' ')).body.error.fields).toHaveProperty('signer_name');
});

test('only an admin uploads the document signed on paper', async () => {
  const upload = async () => ({ version: await versionNow(), signed_document_file_id: await draw({ type: 'application/pdf' }) });
  expect((await send(await upload())).status).toBe(403);
  await as('admin');
  const paper = await upload();
  const answers = [await send(paper), await send(paper)];
  expect(answers.map(({ status, body }) => [status, body.signed_pdf_file_id])).toEqual([[200, paper.signed_document_file_id], [200, paper.signed_document_file_id]]);
  // Another one does not take its place, neither here nor in the database.
  expect((await send(await upload())).body.error).toMatchObject({ code: 'INVALID_TRANSITION', message: 'Ya se subió el documento firmado. Para cambiarlo, regresa la estimación a borrador.' });
  await expect(run(sql`update estimates set signed_pdf_file_id = ${await draw({ type: 'application/pdf' })} where id = ${id}`)).rejects.toThrow();
  for (const role of ['resident', 'accountant'] as const) {
    await as(role);
    expect((await sign('client', 'Juan García')).status).toBe(403);
  }
  // It says amounts, so a resident does not open it.
  const open = async () => (await FILE(new Request('https://app.test/'), { params: Promise.resolve({ id: paper.signed_document_file_id }) })).status;
  expect(await open()).toBe(302);
  await as('resident');
  expect(await open()).toBe(404);
});
