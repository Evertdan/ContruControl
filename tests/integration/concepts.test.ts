import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { POST as archive } from '@/app/api/concepts/[id]/archive/route';
import { GET as getOne, PATCH } from '@/app/api/concepts/[id]/route';
import { POST as unarchive } from '@/app/api/concepts/[id]/unarchive/route';
import { GET, POST } from '@/app/api/concepts/route';
import { addInitialConcepts } from '@/core/concepts/application/concepts';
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
beforeEach(async () => { company = await createCompany(db); await as('admin'); });
afterAll(() => db.$client.end());

const as = async (role: Role, where = company) => vi.mocked(currentIdentity).mockResolvedValue(await signIn(where, role));
const request = (method: string, body?: unknown, query = '') => new Request(`https://app.test/${query}`, { method, body: body === undefined ? undefined : JSON.stringify(body) });
const on = (id: string) => ({ params: Promise.resolve({ id }) });
const list = async (query = '') => (await GET(request('GET', undefined, query))).json();
const data = { name: 'Firme de concreto 10 cm', category: 'Cimentación', unit: 'm²', cost_cents: 28500 };

test('a concept is added, edited and archived, and each change is recorded', async () => {
  const id = randomUUID();
  const saved = { id, ...data, version: 1, archived_at: null, updated_at: expect.stringMatching(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/) };
  const first = await POST(request('POST', { id, ...data }));
  expect([first.status, await first.json()]).toEqual([201, saved]);
  expect((await POST(request('POST', { id, ...data }))).status).toBe(200);
  expect((await POST(request('POST', { id, ...data, cost_cents: 1 }))).status).toBe(409);
  expect(await (await PATCH(request('PATCH', { version: 1, ...data, cost_cents: 30000 }), on(id))).json()).toMatchObject({ cost_cents: 30000, version: 2 });
  const late = await PATCH(request('PATCH', { version: 1, ...data }), on(id));
  expect([late.status, (await late.json()).error.current.cost_cents]).toEqual([409, 30000]);
  expect((await archive(request('POST'), on(id))).status).toBe(200);
  expect([(await list()).data.length, (await list('?archived=true')).data[0].id]).toEqual([0, id]);
  expect(await (await unarchive(request('POST'), on(id))).json()).toMatchObject({ archived_at: null, version: 4 });
  const { rows } = await company.run((tx) => tx.execute(sql`select summary, changes from audit_log order by created_at`));
  expect(rows.map(({ summary }) => summary)).toEqual(['Agregó Firme de concreto 10 cm al catálogo.', 'Editó Firme de concreto 10 cm en el catálogo.', 'Archivó Firme de concreto 10 cm del catálogo.', 'Restauró Firme de concreto 10 cm del catálogo.']);
  expect(rows[1]!.changes).toEqual({ cost_cents: { from: 28500, to: 30000 } });
});

test('of two edits at the same time, one wins and the other sees it', async () => {
  const id = randomUUID();
  await POST(request('POST', { id, ...data }));
  const answers = await Promise.all([1000, 2000].map((cost_cents) => PATCH(request('PATCH', { version: 1, ...data, cost_cents }), on(id))));
  expect(answers.map(({ status }) => status).sort()).toEqual([200, 409]);
});

test('a new cost does not change a quote that already has the concept', async () => {
  const [id, quote] = [randomUUID(), randomUUID()];
  await POST(request('POST', { id, ...data }));
  await company.run(async (tx) => {
    await tx.execute(sql`insert into quotes (id, organization_id, created_by, project_name, tax_rate) values (${quote}, ${company.id}, 'user', 'Casa', 0.16)`);
    await tx.execute(sql`insert into quote_items (id, organization_id, created_by, quote_id, concept_id, name, unit, quantity, unit_cost_cents, unit_price_cents, total_cents) values (${randomUUID()}, ${company.id}, 'user', ${quote}, ${id}, ${data.name}, 'm²', 1, 28500, 35625, 35625)`);
  });
  expect(await (await PATCH(request('PATCH', { version: 1, ...data, cost_cents: 99900 }), on(id))).json()).toMatchObject({ cost_cents: 99900 });
  const { rows } = await company.run((tx) => tx.execute(sql`select unit_cost_cents::int as cost from quote_items`));
  expect(rows).toEqual([{ cost: 28500 }]);
});

test('a new company starts with the concepts of guide 06, in pages by name', async () => {
  await company.run((tx) => addInitialConcepts(tx, { organizationId: company.id, userId: 'user' }));
  const first = await list('?limit=6');
  const second = await list(`?limit=6&cursor=${first.next_cursor}`);
  expect([first.data.length, second.data.length, second.next_cursor]).toEqual([6, 4, null]);
  expect([...first.data, ...second.data].map(({ name }) => name)).toEqual(['Castillos', 'Columnas', 'Contratrabes', 'Excavación', 'Losa', 'Muro de block', 'Muro de tabique', 'Plantilla de concreto', 'Trabes', 'Zapatas']);
  const found = async (q: string) => (await list(`?q=${encodeURIComponent(q)}`)).data.map(({ name }: { name: string }) => name);
  expect([await found('EXCAVACION'), await found('muros'), await found('100%')]).toEqual([['Excavación'], ['Castillos', 'Muro de block', 'Muro de tabique'], []]);
  expect([...first.data, ...second.data].find(({ name }) => name === 'Zapatas')).toMatchObject({ category: 'Cimentación', unit: 'm³', cost_cents: 280000 });
});

test('each role does what guide 07 says, and wrong data is refused', async () => {
  const id = randomUUID();
  await POST(request('POST', { id, ...data }));
  const wrong = await POST(request('POST', { id: randomUUID(), name: 'x', category: '', unit: '', cost_cents: -1 }));
  expect([wrong.status, Object.keys((await wrong.json()).error.fields)]).toEqual([422, ['name', 'category', 'unit', 'cost_cents']]);
  const all = async () => [await GET(request('GET')), await getOne(request('GET'), on(id)), await POST(request('POST', { id, ...data })), await PATCH(request('PATCH', { version: 1, ...data }), on(id)), await archive(request('POST'), on(id)), await unarchive(request('POST'), on(id))].map(({ status }) => status);
  for (const [role, expected] of [['manager', [200, 200, 200, 200, 200, 200]], ['accountant', [200, 200, 403, 403, 403, 403]], ['resident', [403, 403, 403, 403, 403, 403]]] as const) {
    await as(role);
    expect([role, await all()]).toEqual([role, expected]);
  }
  await as('admin', await createCompany(db));
  expect(await all()).toEqual([200, 404, 409, 404, 404, 404]);
});
