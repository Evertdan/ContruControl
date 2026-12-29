import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { POST as duplicate } from '@/app/api/quotes/[id]/duplicate/route';
import { GET, POST } from '@/app/api/quotes/route';
import type { Role } from '@/core/shared/permissions';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { currentIdentity } from '@/lib/server/session';
import { createCompany, signIn } from './fixtures';

vi.mock('@/lib/server/session', () => ({ currentIdentity: vi.fn(async () => null) }));

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
let company: Awaited<ReturnType<typeof createCompany>>;
let [garcia, lopez, concept]: string[] = [];
beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  vi.stubEnv('DATABASE_URL', url);
});
beforeEach(async () => {
  company = await createCompany(db);
  [garcia, lopez, concept] = [randomUUID(), randomUUID(), randomUUID()];
  await run(sql`insert into clients (id, organization_id, created_by, name, contact_name, phone) values
    (${garcia}, ${company.id}, 'user', 'Familia García', 'Ana', '+527712345678'), (${lopez}, ${company.id}, 'user', 'Familia López', 'Luis', '+527712345679')`);
  await run(sql`insert into concepts (id, organization_id, created_by, name, category, unit, cost_cents) values (${concept}, ${company.id}, 'user', 'Cimentación', 'Cimentación', 'm³', 280000)`);
  await as('admin');
});
afterAll(() => db.$client.end());

const run = (query: ReturnType<typeof sql>) => company.run((tx) => tx.execute(query));
const as = async (role: Role, where = company) => vi.mocked(currentIdentity).mockResolvedValue(await signIn(where, role));
const request = (method: string, body?: unknown, query = '') => new Request(`https://app.test/${query}`, { method, body: body === undefined ? undefined : JSON.stringify(body) });
const line = (changes = {}) => ({ id: randomUUID(), concept_id: null, name: 'Flete', category: null, unit: 'viaje', quantity: '1', quantity_is_manual: true, unit_cost_cents: 100_000, ...changes });
async function create(name: string, client: string | null, changes = {}) {
  const id = randomUUID();
  const items = [line({ concept_id: concept, name: 'Cimentación', unit: 'm³', quantity: '25', unit_cost_cents: 280_000 }), line()];
  const answer = await POST(request('POST', { id, client_id: client, project_name: name, location: 'Pachuca, Hidalgo', surface_m2: '120', levels: 2, validity_days: 20, payment_terms: 'Quincenal', advance_rate: '0.5', markup_rate: '0.25', notes: 'Sin permisos', items, ...changes }));
  expect(answer.status).toBe(201);
  return id;
}
const list = async (query = '') => (await GET(request('GET', undefined, query))).json();
const names = async (query: string) => (await list(query)).data.map((quote: { project_name: string }) => quote.project_name);
const copy = async (id: string, body: object) => {
  const answer = await duplicate(request('POST', body), { params: Promise.resolve({ id }) });
  return { status: answer.status, body: await answer.json() };
};
const today = sql`(now() at time zone 'America/Mexico_City')::date`;

test('quotes are listed by status with the totals of the company', async () => {
  await create('Barda', null);
  const sent = await create('Casa residencial', garcia!);
  const late = await create('Patio', lopez!);
  const accepted = await create('Remodelación', lopez!);
  const old = await create('Bodega', lopez!);
  await run(sql`update quotes set status = 'sent', folio = 'COT-2026-0025', sent_at = now(), expires_on = ${today} where id = ${sent}`);
  await run(sql`update quotes set status = 'sent', folio = 'COT-2026-0024', sent_at = now(), expires_on = ${today} - 1 where id = ${late}`);
  await run(sql`update quotes set status = 'accepted', folio = 'COT-2026-0021', decided_at = now() where id = ${accepted}`);
  await run(sql`update quotes set status = 'accepted', folio = 'COT-2026-0020', decided_at = now() - interval '40 days' where id = ${old}`);
  const all = await list();
  expect(all.data.map((quote: { project_name: string; status: string }) => [quote.project_name, quote.status])).toEqual([['Bodega', 'accepted'], ['Remodelación', 'accepted'], ['Patio', 'expired'], ['Casa residencial', 'sent'], ['Barda', 'draft']]);
  const each = 10_295_000; // (25 × $3,500 + $1,250) × 1.16
  expect(all.totals).toEqual({ waiting: { count: 1, total_cents: each }, accepted_this_month: { count: 1, total_cents: each }, draft: { count: 1, total_cents: each } });
  const [{ day }] = (await run(sql`select ${today}::text as day`)).rows as [{ day: string }];
  expect(all.data[3]).toEqual({ id: sent, folio: 'COT-2026-0025', status: 'sent', client_id: garcia, client_name: 'Familia García', project_name: 'Casa residencial', issued_on: day, expires_on: day, total_cents: each, version: 2 });
  expect([await names('?status=sent'), await names('?status=expired'), await names('?q=0021'), await names('?q=garcia'), await names('?q=BARDA'), await names('?status=draft&q=garcia')])
    .toEqual([['Casa residencial'], ['Patio'], ['Remodelación'], ['Casa residencial'], ['Barda'], []]);
  const first = await list('?limit=3');
  const second = await list(`?limit=3&cursor=${first.next_cursor}`);
  // The test of the hourly task shares this database and can expire the late one meanwhile, which changes its version.
  const steady = (rows: { version: number }[]) => rows.map(({ version: _, ...rest }) => rest);
  expect(steady([...first.data, ...second.data])).toEqual(steady(all.data));
  expect([second.next_cursor, 'totals' in second]).toEqual([null, false]);
  const forged = Buffer.from(JSON.stringify(['x', sent])).toString('base64url');
  for (const query of ['?status=x', `?cursor=${forged}`]) expect((await GET(request('GET', undefined, query))).status).toBe(422);
});

test('a copy is a new draft for the chosen client with the current costs', async () => {
  const id = await create('Casa residencial', garcia!);
  await run(sql`update quotes set status = 'rejected', folio = 'COT-2026-0025' where id = ${id}`);
  await run(sql`update concepts set cost_cents = 300000 where id = ${concept}`);
  const body = { id: randomUUID(), client_id: lopez };
  const first = await copy(id, body);
  expect(first).toMatchObject({ status: 201, body: {
    id: body.id, client_id: lopez, status: 'draft', folio: null, version: 1, project_name: 'Casa residencial', location: 'Pachuca, Hidalgo', validity_days: 20, payment_terms: 'Quincenal', advance_rate: '0.5', markup_rate: '0.25', notes: 'Sin permisos',
    items: [{ name: 'Cimentación', quantity: '25', unit_cost_cents: 300_000, unit_price_cents: 375_000 }, { name: 'Flete', unit_cost_cents: 100_000 }], subtotal_cents: 9_500_000,
  } });
  await run(sql`update concepts set cost_cents = 310000 where id = ${concept}`);
  expect(await copy(id, body)).toEqual({ status: 200, body: first.body });
  expect((await copy(id, { ...body, client_id: garcia })).status).toBe(409);
  expect((await copy(id, { id: randomUUID(), client_id: randomUUID() })).body.error.fields).toHaveProperty('client_id');
  expect((await run(sql`select summary from audit_log order by created_at desc limit 1`)).rows).toEqual([{ summary: 'Duplicó la cotización COT-2026-0025.' }]);
  expect((await list()).data).toHaveLength(2);
});

test('only those who quote can copy, and nobody sees another company', async () => {
  const id = await create('Casa residencial', garcia!);
  const attempt = async () => [(await GET(request('GET'))).status, (await copy(id, { id: randomUUID(), client_id: null })).status];
  for (const [role, expected] of [['manager', [200, 201]], ['accountant', [200, 403]], ['resident', [403, 403]]] as const) {
    await as(role);
    expect([role, await attempt()]).toEqual([role, expected]);
  }
  await as('admin', await createCompany(db));
  expect(await attempt()).toEqual([200, 404]);
  expect(await list()).toMatchObject({ data: [], totals: { waiting: { count: 0, total_cents: 0 } } });
});
