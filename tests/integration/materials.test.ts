import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { POST as archive } from '@/app/api/materials/[id]/archive/route';
import { GET as getOne, PATCH } from '@/app/api/materials/[id]/route';
import { POST as unarchive } from '@/app/api/materials/[id]/unarchive/route';
import { GET, POST } from '@/app/api/materials/route';
import { getAuthContext } from '@/core/access/application/get-auth-context';
import { requestUpload } from '@/core/files/application/files';
import type { Role } from '@/core/shared/permissions';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { findFileRecords } from '@/db/files';
import { currentIdentity } from '@/lib/server/session';
import type { Storage } from '@/lib/server/storage';
import { createCompany, signIn } from './fixtures';

vi.mock('@/lib/server/session', () => ({ currentIdentity: vi.fn(async () => null) }));

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
let company: Awaited<ReturnType<typeof createCompany>>;
let warehouse: string;
beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  vi.stubEnv('DATABASE_URL', url);
});
beforeEach(async () => { company = await createCompany(db); warehouse = await place('Bodega central'); await as('admin'); });
afterAll(() => db.$client.end());

const as = async (role: Role, projects = [company.project]) => { const identity = await signIn(company, role, projects); vi.mocked(currentIdentity).mockResolvedValue(identity); return getAuthContext(identity, db); };
const run = async (query: ReturnType<typeof sql>) => (await company.run((tx) => tx.execute(query))).rows;
async function place(name: string, archived = false) {
  const id = randomUUID();
  await run(sql`insert into inventory_locations (id, organization_id, created_by, name, kind, archived_at) values (${id}, ${company.id}, 'user', ${name}, 'warehouse', ${archived ? sql`now()` : null})`);
  return id;
}
const request = (method: string, body?: unknown, query = '') => new Request(`https://app.test/${query}`, { method, body: body === undefined ? undefined : JSON.stringify(body) });
const on = (id: string) => ({ params: Promise.resolve({ id }) });
const answerOf = async (response: Promise<Response>) => { const answer = await response; return { status: answer.status, body: await answer.json() }; };
const cement = { name: 'Cemento gris 50 kg', unit: 'bulto', category: 'Cemento' };
const create = (fields = {}) => answerOf(POST(request('POST', { id: randomUUID(), ...cement, ...fields })));
const edit = (id: string, version: number, fields = {}) => answerOf(PATCH(request('PATCH', { version, ...cement, ...fields }), on(id)));

test('a material starts with what there is, and the stock is an adjustment', async () => {
  const id = randomUUID();
  const start = { location_id: warehouse, quantity: '40.50', unit_cost_cents: 185_00, minimum_quantity: '30' };
  const first = await create({ id, start });
  expect(first).toEqual({ status: 201, body: { id, ...cement, last_cost_cents: 185_00, version: expect.any(Number), archived_at: null } });
  expect((await create({ id, start })).status).toBe(200);
  for (const change of [{ quantity: '41' }, { unit_cost_cents: 1 }, { minimum_quantity: '31' }]) expect((await create({ id, start: { ...start, ...change } })).status).toBe(409);
  expect(await run(sql`select quantity::float8 as quantity from material_stock where material_id = ${id}`)).toEqual([{ quantity: 40.5 }]);
  expect(await run(sql`select type, reason, unit_cost_cents::int as cost from stock_movements`)).toEqual([{ type: 'adjustment', reason: 'Existencia inicial', cost: 185_00 }]);
  expect(await run(sql`select minimum_quantity::float8 as minimum from material_minimums where material_id = ${id}`)).toEqual([{ minimum: 30 }]);
});

test('what a project already had is charged to it once, unless it is already in its costs', async () => {
  const site = (await run(sql`select id from inventory_locations where project_id = ${company.project}`))[0]!.id;
  const start = { location_id: site, quantity: '2.5', unit_cost_cents: 185_01 };
  const costs = () => run(sql`select project_id, budget_category_id as line, amount_cents::int as cents, source_type from cost_entries order by created_at`);
  expect((await create({ start })).body.error.fields).toEqual({ 'start.is_in_costs': 'Di si este material ya está en los gastos de la obra.' });
  const paid = { id: randomUUID(), start: { ...start, is_in_costs: true } };
  expect([(await create(paid)).status, await costs()]).toEqual([201, []]);
  const unpaid = { id: randomUUID(), name: 'Arena', start: { ...start, is_in_costs: false } };
  expect((await Promise.all([create(unpaid), create(unpaid)])).map(({ status }) => status).sort()).toEqual([200, 201]);
  expect((await create({ ...unpaid, start: paid.start })).status).toBe(409);
  const charged = [{ project_id: company.project, line: null, cents: 462_53, source_type: 'stock_movement' }];
  expect(await costs()).toEqual(charged);
  // A warehouse is of no project, and a minimum is no material.
  expect((await create({ name: 'Cal', start: { ...start, location_id: warehouse, is_in_costs: false } })).status).toBe(201);
  expect((await create({ name: 'Yeso', start: { ...start, quantity: '0', minimum_quantity: '5' } })).status).toBe(201);
  await run(sql`update projects set status = 'suspended', status_changed_at = '2026-01-15T18:00:00Z' where id = ${company.project}`);
  expect((await create({ name: 'Grava', start: unpaid.start })).body.error.code).toBe('INVALID_TRANSITION');
  expect(await costs()).toEqual(charged);
});

test('without a cost there is nothing to charge to a project, and what is charged stays in its activity without amounts', async () => {
  const site = (await run(sql`select id from inventory_locations where project_id = ${company.project}`))[0]!.id;
  const start = { location_id: site, quantity: '2.5' };
  for (const cost of [{}, { unit_cost_cents: 0 }]) {
    const { status, body } = await create({ start: { ...start, ...cost, is_in_costs: false } });
    expect([status, body.error?.fields]).toEqual([422, { 'start.unit_cost_cents': 'Escribe el costo para cargarlo a la obra.' }]);
  }
  expect((await create({ start: { ...start, is_in_costs: true } })).status).toBe(201);
  const activity = () => run(sql`select summary, action, entity_type from audit_log where project_id = ${company.project} and entity_type = 'stock_movement'`);
  expect(await activity()).toEqual([]);
  const unpaid = { id: randomUUID(), name: 'Arena', start: { ...start, unit_cost_cents: 185_01, is_in_costs: false } };
  expect([(await create(unpaid)).status, (await create(unpaid)).status]).toEqual([201, 200]);
  expect(await activity()).toEqual([{ summary: 'Cargó a la obra 2.5 bultos de Arena que ya había en Casa de prueba.', action: 'inventory.adjust', entity_type: 'stock_movement' }]);
});

test('without stock it keeps the cost and the minimum, and a wrong place saves nothing', async () => {
  const [id, start] = [randomUUID(), { location_id: warehouse, unit_cost_cents: 185_00, minimum_quantity: '5' }];
  expect(await create({ id, start })).toMatchObject({ status: 201, body: { last_cost_cents: 185_00 } });
  expect((await create({ id, start })).status).toBe(200);
  expect((await create({ id, start: { ...start, minimum_quantity: '6' } })).status).toBe(409);
  expect(await run(sql`select 1 from stock_movements`)).toEqual([]);
  const closed = await place('Bodega vieja', true);
  expect((await create({ start: { location_id: closed, quantity: '1' } })).status).toBe(409);
  expect((await create({ start: { location_id: randomUUID(), quantity: '1' } })).status).toBe(404);
  expect((await create({ start: { location_id: warehouse, quantity: '-1' } })).status).toBe(422);
  expect(await run(sql`select count(*)::int as count from materials`)).toEqual([{ count: 1 }]);
});

test('the unit does not change once there is stock in it', async () => {
  const { body: counted } = await create({ start: { location_id: warehouse, quantity: '40' } });
  expect((await edit(counted.id, counted.version, { unit: 'ton' })).body.error.fields.unit).toBeDefined();
  expect((await edit(counted.id, counted.version, { name: 'Cemento blanco' })).body).toMatchObject({ name: 'Cemento blanco', unit: 'bulto' });
  for (const start of [{ unit_cost_cents: 185_00 }, { minimum_quantity: '5' }]) {
    const { body } = await create({ start: { location_id: warehouse, ...start } });
    expect((await edit(body.id, body.version, { unit: 'ton' })).status).toBe(422);
  }
  const { body: unused } = await create();
  expect((await edit(unused.id, unused.version, { unit: 'ton' })).body.unit).toBe('ton');
});

test('the list finds by name and category, and leaves out the archived ones', async () => {
  const { body: { id } } = await create();
  await create({ name: 'Varilla 3/8', unit: 'pza', category: 'Acero' });
  const names = async (query = '') => (await answerOf(GET(request('GET', undefined, query)))).body.data.map(({ name }: { name: string }) => name);
  expect(await names()).toEqual(['Cemento gris 50 kg', 'Varilla 3/8']);
  expect(await names('?q=ACERO')).toEqual(['Varilla 3/8']);
  expect((await answerOf(archive(request('POST'), on(id)))).status).toBe(200);
  expect([await names(), await names('?archived=true')]).toEqual([['Varilla 3/8'], ['Cemento gris 50 kg']]);
  await answerOf(unarchive(request('POST'), on(id)));
  expect(await names()).toHaveLength(2);
});

test('each role sees and changes what it should', async () => {
  const other = randomUUID();
  await run(sql`insert into projects (id, organization_id, created_by, client_id, name, location, contract_cents, tax_rate, start_date, execution_days) select ${other}, organization_id, 'user', client_id, 'Otra obra', 'Puebla', 100, 0.16, '2026-01-05', 30 from projects where id = ${company.project}`);
  const placeOf = async (project: string) => (await run(sql`select id from inventory_locations where project_id = ${project}`))[0]!.id as string;
  const [mine, foreign] = [await placeOf(company.project), await placeOf(other)];
  await as('manager');
  expect((await create({ start: { location_id: foreign, quantity: '1' } })).status).toBe(404);
  const { status, body } = await create({ start: { location_id: mine, quantity: '1', unit_cost_cents: 10_00, is_in_costs: true } });
  expect(status).toBe(201);
  await as('resident');
  expect(await answerOf(getOne(request('GET'), on(body.id)))).toMatchObject({ status: 200, body: { name: cement.name, photos: [] } });
  expect((await answerOf(getOne(request('GET'), on(body.id)))).body).not.toHaveProperty('last_cost_cents');
  expect((await create()).status).toBe(403);
  expect((await edit(body.id, body.version)).status).toBe(403);
  await as('accountant');
  expect((await answerOf(getOne(request('GET'), on(body.id)))).body.last_cost_cents).toBe(10_00);
  expect((await create()).status).toBe(403);
});

test('a photo is of one material, and whoever sees the material sees it', async () => {
  const { body: { id } } = await create();
  const { body: { id: second } } = await create({ name: 'Varilla 3/8', unit: 'pza' });
  const storage = { uploadLink: async () => 'https://storage.test/upload' } as unknown as Storage;
  const photo = { id: randomUUID(), name: 'cemento.jpg', type: 'image/jpeg', size: 10, sha256: 'a'.repeat(64) };
  const admin = await as('admin');
  await requestUpload({ db, storage }, admin, { ...photo, material_id: id });
  expect((await answerOf(getOne(request('GET'), on(id)))).body.photos).toMatchObject([{ id: photo.id, status: 'pending' }]);
  await expect(requestUpload({ db, storage }, admin, { ...photo, material_id: second })).rejects.toMatchObject({ code: 'IDEMPOTENCY_CONFLICT' });
  await expect(requestUpload({ db, storage }, await as('resident'), { ...photo, id: randomUUID(), material_id: id })).rejects.toMatchObject({ code: 'FORBIDDEN' });
  expect((await company.run((tx) => findFileRecords(tx, photo.id))).records).toMatchObject([{ action: 'material.read', projectId: null }]);
});
