import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { POST as DECIDE } from '@/app/api/estimates/[id]/decide/route';
import { POST as REOPEN } from '@/app/api/estimates/[id]/reopen/route';
import { PATCH } from '@/app/api/estimates/[id]/route';
import { POST as SEND } from '@/app/api/estimates/[id]/send/route';
import { POST as SIGN } from '@/app/api/estimates/[id]/signatures/route';
import { POST } from '@/app/api/estimates/route';
import type { Role } from '@/core/shared/permissions';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { currentIdentity } from '@/lib/server/session';
import { createCompany, signIn } from './fixtures';

vi.mock('@/lib/server/session', () => ({ currentIdentity: vi.fn(async () => null) }));

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
let company: Awaited<ReturnType<typeof createCompany>>;
let [item, user] = ['', ''];
beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  vi.stubEnv('DATABASE_URL', url);
});
beforeEach(async () => {
  company = await createCompany(db);
  await run(sql`update projects set contract_cents = 1000000 where id = ${company.project}`);
  item = randomUUID();
  const category = randomUUID();
  await run(sql`insert into budget_categories (id, organization_id, created_by, project_id, name) values (${category}, ${company.id}, 'user', ${company.project}, 'Obra negra')`);
  await run(sql`insert into budget_items (id, organization_id, created_by, project_id, budget_category_id, name, unit, quantity, unit_cost_cents, unit_price_cents, total_cost_cents, total_price_cents) values (${item}, ${company.id}, 'user', ${company.project}, ${category}, 'Muros', 'm²', 100, 100, 10000, 10000, 1000000)`);
  await as('manager');
});
afterAll(() => db.$client.end());

const as = async (role: Role, projects = [company.project]) => {
  const identity = await signIn(company, role, projects);
  user = identity.userId;
  vi.mocked(currentIdentity).mockResolvedValue(identity);
};
const run = async (query: ReturnType<typeof sql>) => (await company.run((tx) => tx.execute(query))).rows;
type Route = (request: Request, context: { params: Promise<{ id: string }> }) => Promise<Response>;
const ask = async (route: Route, id: string, body: object, method = 'POST') => { const answer = await route(new Request('https://app.test/', { method, body: JSON.stringify(body) }), { params: Promise.resolve({ id }) }); return { status: answer.status, body: await answer.json() }; };
const create = async (quantity = '40') => (await ask(POST, '', { id: randomUUID(), project_id: company.project, issue_date: '2026-01-22', due_date: '2026-01-29', items: [{ budget_item_id: item, quantity }] })).body as { id: string; version: number };
const sent = async () => { const { id, version } = await create(); return (await ask(SEND, id, { version })).body as { id: string; version: number; folio: string }; };
async function sign(id: string, party: string) {
  const file = randomUUID();
  await run(sql`insert into files (id, organization_id, created_by, storage_key, original_name, mime_type, size_bytes, sha256, status) values (${file}, ${company.id}, ${user}, ${file}, 'firma.png', 'image/png', 10, ${'a'.repeat(64)}, 'ready')`);
  const [{ version }] = (await run(sql`select version from estimates where id = ${id}`)) as [{ version: number }];
  return (await ask(SIGN, id, { version, party, signer_name: 'Juan García', signature_file_id: file })).body as { version: number };
}
const signed = async () => { const { id } = await sent(); await sign(id, 'client'); return { id, version: (await sign(id, 'contractor')).version }; };
const accounts = () => run(sql`select source_id, status, description, due_date::text as due_date, subtotal_cents::float8 as subtotal, tax_cents::float8 as tax, total_cents::float8 as total from receivables where source_type = 'estimate'`);

test('sending gives the folio once, and asking again changes nothing', async () => {
  const { id, version } = await create();
  const both = await Promise.all([ask(SEND, id, { version }), ask(SEND, id, { version })]);
  expect(both.map(({ status, body }) => [status, body.status, body.folio])).toEqual([[200, 'sent', both[0].body.folio], [200, 'sent', both[0].body.folio]]);
  expect(both[0].body.folio).toMatch(/^EST-\d{4}-001$/);
  expect((await sent()).folio).toMatch(/-002$/);
});

test('approving needs both signatures and opens a single account', async () => {
  const { id, version } = await sent();
  expect((await ask(DECIDE, id, { version, decision: 'approved' })).body.error).toMatchObject({ code: 'INVALID_TRANSITION', message: expect.stringContaining('Faltan firmas') });
  await sign(id, 'client');
  const last = await sign(id, 'contractor');
  const both = await Promise.all([1, 2].map(() => ask(DECIDE, id, { version: last.version, decision: 'approved' })));
  expect(both.map(({ status, body }) => [status, body.status])).toEqual([[200, 'approved'], [200, 'approved']]);
  expect(await accounts()).toEqual([{ source_id: id, status: 'open', description: expect.stringMatching(/^Estimación EST-\d{4}-001 de Casa de prueba$/), due_date: '2026-01-29', subtotal: 4_000_00, tax: 640_00, total: 4_640_00 }]);
});

test('the document signed on paper is enough, and an estimate of $0 has nothing to collect', async () => {
  const { id, version } = await create();
  await run(sql`update estimates set amortization_rate = 1, amortization_cents = subtotal_cents, tax_cents = 0, total_cents = 0 where id = ${id}`);
  const { body } = await ask(SEND, id, { version: version + 1 });
  await run(sql`insert into files (id, organization_id, created_by, storage_key, original_name, mime_type, size_bytes, sha256) values (${item}, ${company.id}, 'user', ${item}, 'firmada.pdf', 'application/pdf', 10, ${'a'.repeat(64)})`);
  await run(sql`update estimates set signed_pdf_file_id = ${item} where id = ${id}`);
  expect((await ask(DECIDE, id, { version: body.version + 1, decision: 'approved' })).body.status).toBe('paid');
  expect(await accounts()).toEqual([]);
});

test('rejecting says why, and going back to draft asks for new signatures', async () => {
  const { id, version } = await signed();
  expect((await ask(DECIDE, id, { version, decision: 'rejected' })).body.error.fields).toHaveProperty('reason');
  const rejected = await ask(DECIDE, id, { version, decision: 'rejected', reason: 'Falta un muro' });
  expect(rejected.body).toMatchObject({ status: 'rejected', status_reason: 'Falta un muro' });
  const { body } = await ask(REOPEN, id, { version: rejected.body.version });
  expect(body).toMatchObject({ status: 'draft', status_reason: null, signatures: [], folio: rejected.body.folio });
  const edited = await ask(PATCH, id, { version: body.version, issue_date: '2026-01-22', due_date: '2026-01-29', items: [{ budget_item_id: item, quantity: '50' }] }, 'PATCH');
  expect(edited.body).toMatchObject({ subtotal_cents: 5_000_00 });
  const again = await ask(SEND, id, { version: edited.body.version });
  expect(again.body.folio).toBe(rejected.body.folio);
  expect((await ask(DECIDE, id, { version: again.body.version, decision: 'approved' })).body.error.message).toContain('Faltan firmas');
});

test('only the valid steps are possible, on what this person saw', async () => {
  const { id, version } = await create();
  expect((await ask(DECIDE, id, { version, decision: 'approved' })).body.error.code).toBe('INVALID_TRANSITION');
  expect((await ask(SEND, id, { version: 9 })).body.error.code).toBe('VERSION_CONFLICT');
  const done = await signed();
  const { body } = await ask(DECIDE, done.id, { version: done.version, decision: 'approved' });
  for (const [route, more] of [[REOPEN, {}], [SEND, {}], [DECIDE, { decision: 'rejected', reason: 'Ya no' }]] as const) expect((await ask(route, done.id, { version: body.version, ...more })).body.error.code).toBe('INVALID_TRANSITION');
  await run(sql`update projects set status = 'suspended' where id = ${company.project}`);
  expect((await ask(SEND, id, { version })).body.error.code).toBe('INVALID_TRANSITION');
});

test('only who runs the project sends and decides', async () => {
  const { id, version } = await create();
  for (const role of ['resident', 'accountant'] as const) {
    await as(role);
    expect([(await ask(SEND, id, { version })).status, (await ask(DECIDE, id, { version, decision: 'approved' })).status, (await ask(REOPEN, id, { version })).status]).toEqual([403, 403, 403]);
  }
  await as('manager', []);
  expect((await ask(SEND, id, { version })).status).toBe(404);
});

test('going back to draft also drops the document signed on paper', async () => {
  const { id, version } = await sent();
  await run(sql`insert into files (id, organization_id, created_by, storage_key, original_name, mime_type, size_bytes, sha256) values (${item}, ${company.id}, 'user', ${item}, 'firmada.pdf', 'application/pdf', 10, ${'a'.repeat(64)})`);
  await run(sql`update estimates set signed_pdf_file_id = ${item} where id = ${id}`);
  const { body } = await ask(REOPEN, id, { version: version + 1 });
  expect(body).toMatchObject({ status: 'draft', signed_pdf_file_id: null });
  const again = await ask(SEND, id, { version: body.version });
  expect((await ask(DECIDE, id, { version: again.body.version, decision: 'approved' })).body.error.message).toContain('Faltan firmas');
});
