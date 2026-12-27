import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { POST as archive } from '@/app/api/quote-templates/[id]/archive/route';
import { GET as getOne, PATCH } from '@/app/api/quote-templates/[id]/route';
import { POST as unarchive } from '@/app/api/quote-templates/[id]/unarchive/route';
import { GET, POST } from '@/app/api/quote-templates/route';
import type { Role } from '@/core/shared/permissions';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { currentIdentity } from '@/lib/server/session';
import { createCompany, signIn } from './fixtures';

vi.mock('@/lib/server/session', () => ({ currentIdentity: vi.fn(async () => null) }));

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
let company: Awaited<ReturnType<typeof createCompany>>;
let [walls, wiring]: string[] = [];
beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  vi.stubEnv('DATABASE_URL', url);
});
beforeEach(async () => {
  company = await createCompany(db);
  [walls, wiring] = [randomUUID(), randomUUID()];
  await company.run((tx) => tx.execute(sql`insert into concepts (id, organization_id, created_by, name, category, unit, cost_cents) values
    (${walls}, ${company.id}, 'user', 'Muro de block', 'Albañilería', 'm²', 42000), (${wiring}, ${company.id}, 'user', 'Instalaciones', 'Instalaciones', 'nivel', 2800000)`));
  await as('admin');
});
afterAll(() => db.$client.end());

const as = async (role: Role, where = company) => vi.mocked(currentIdentity).mockResolvedValue(await signIn(where, role));
const request = (method: string, body?: unknown, query = '') => new Request(`https://app.test/${query}`, { method, body: body === undefined ? undefined : JSON.stringify(body) });
const on = (id: string) => ({ params: Promise.resolve({ id }) });
const rule = (concept_id: string, fixed_quantity = '0', per_m2 = '0', per_level = '0') => ({ concept_id, fixed_quantity, per_m2, per_level });
const house = () => ({ name: 'Casa residencial', description: null, items: [rule(walls!, '0', '1.250'), rule(wiring!, '0', '0', '1')] });

test('a template keeps its concepts in order, with their current cost', async () => {
  const id = randomUUID();
  const first = await POST(request('POST', { id, ...house() }));
  const saved = {
    id, name: 'Casa residencial', description: null, version: 1, archived_at: null,
    items: [{ ...rule(walls!, '0', '1.25'), name: 'Muro de block', category: 'Albañilería', unit: 'm²', cost_cents: 42000 }, { ...rule(wiring!, '0', '0', '1'), name: 'Instalaciones', category: 'Instalaciones', unit: 'nivel', cost_cents: 2800000 }],
  };
  expect([first.status, await first.json()]).toEqual([201, saved]);
  const again = await POST(request('POST', { id, ...house() }));
  expect([again.status, await again.json()]).toEqual([200, saved]);
  expect((await POST(request('POST', { id, ...house(), items: [rule(walls!, '1')] }))).status).toBe(409);
  await company.run((tx) => tx.execute(sql`update concepts set cost_cents = 50000 where id = ${walls!}`));
  expect((await (await getOne(request('GET'), on(id))).json()).items[0].cost_cents).toBe(50000);
  expect((await (await GET(request('GET'))).json()).data).toEqual([{ id, name: 'Casa residencial', description: null, version: 1, archived_at: null, concepts: 2, by_m2: true, by_level: true }]);
});

test('changing only the concepts is also an edit', async () => {
  const id = randomUUID();
  await POST(request('POST', { id, ...house() }));
  const items = [rule(wiring!, '0', '0', '2')];
  const edited = await PATCH(request('PATCH', { version: 1, ...house(), items }), on(id));
  expect(await edited.json()).toMatchObject({ version: 2, items: [{ concept_id: wiring, per_level: '2' }] });
  expect(await (await PATCH(request('PATCH', { version: 2, ...house(), items }), on(id))).json()).toMatchObject({ version: 2 });
  const late = await PATCH(request('PATCH', { version: 1, ...house() }), on(id));
  expect([late.status, (await late.json()).error.current]).toMatchObject([409, { version: 2, items: [{ concept_id: wiring, per_level: '2' }] }]);
  const { rows } = await company.run((tx) => tx.execute(sql`select summary, changes from audit_log order by created_at`));
  expect(rows).toMatchObject([{ summary: 'Creó la plantilla Casa residencial.' }, { summary: 'Editó la plantilla Casa residencial.', changes: { lines: { to: JSON.stringify([[wiring, '0', '0', '2']]) } } }]);
  expect(rows).toHaveLength(2);
  expect((await archive(request('POST'), on(id))).status).toBe(200);
  await POST(request('POST', { id: randomUUID(), ...house(), name: 'Remodelación' }));
  await POST(request('POST', { id: randomUUID(), ...house(), name: 'Bodega' }));
  const names = async (query: string) => (await (await GET(request('GET', undefined, query))).json()).data.map(({ name }: { name: string }) => name);
  const { next_cursor } = await (await GET(request('GET', undefined, '?limit=1'))).json();
  expect([await names('?archived=true'), await names('?limit=1'), await names(`?cursor=${next_cursor}`)]).toEqual([['Casa residencial'], ['Bodega'], ['Remodelación']]);
  expect(await (await unarchive(request('POST'), on(id))).json()).toMatchObject({ archived_at: null, items });
});

test('wrong concepts are refused, each with its place', async () => {
  const stranger = await createCompany(db);
  const other = randomUUID();
  await stranger.run((tx) => tx.execute(sql`insert into concepts (id, organization_id, created_by, name, category, unit, cost_cents) values (${other}, ${stranger.id}, 'user', 'Ajeno', 'x', 'm²', 1)`));
  for (const [items, field] of [
    [[], 'items'], [[rule(walls!, '1'), rule(walls!, '2')], 'items'], [[rule(walls!)], 'items.0'],
    [[rule(walls!, '1.23456')], 'items.0.fixed_quantity'], [[rule(walls!, '1'), rule(other, '1')], 'items.1.concept_id'],
  ] as const) {
    const answer = await POST(request('POST', { id: randomUUID(), ...house(), items }));
    expect([answer.status, Object.keys((await answer.json()).error.fields)]).toEqual([422, [field]]);
  }
});

test('each role does what guide 07 says for the catalogue', async () => {
  const id = randomUUID();
  await POST(request('POST', { id, ...house() }));
  const all = async () => [await GET(request('GET')), await getOne(request('GET'), on(id)), await PATCH(request('PATCH', { version: 1, ...house() }), on(id)), await archive(request('POST'), on(id)), await unarchive(request('POST'), on(id))].map(({ status }) => status);
  for (const [role, expected] of [['accountant', [200, 200, 403, 403, 403]], ['resident', [403, 403, 403, 403, 403]], ['manager', [200, 200, 200, 200, 200]]] as const) {
    await as(role);
    expect([role, await all()]).toEqual([role, expected]);
  }
  await as('admin', await createCompany(db));
  expect(await all()).toEqual([200, 404, 422, 404, 404]);
});
