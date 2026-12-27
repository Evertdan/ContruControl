import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { POST as archive } from '@/app/api/inventory/locations/[id]/archive/route';
import { GET as getOne, PATCH } from '@/app/api/inventory/locations/[id]/route';
import { POST as unarchive } from '@/app/api/inventory/locations/[id]/unarchive/route';
import { GET, POST } from '@/app/api/inventory/locations/route';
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

const as = async (role: Role, projects = [company.project]) => vi.mocked(currentIdentity).mockResolvedValue(await signIn(company, role, projects));
const run = async (query: ReturnType<typeof sql>) => (await company.run((tx) => tx.execute(query))).rows;
const request = (method: string, body?: unknown, query = '') => new Request(`https://app.test/${query}`, { method, body: body === undefined ? undefined : JSON.stringify(body) });
const on = (id: string) => ({ params: Promise.resolve({ id }) });
const answerOf = async (response: Promise<Response>) => { const answer = await response; return { status: answer.status, body: await answer.json() }; };
const create = (name: string, id: string = randomUUID()) => answerOf(POST(request('POST', { id, name })));
const names = async (query = '') => (await answerOf(GET(request('GET', undefined, query)))).body.data.map(({ name }: { name: string }) => name);
const placeOf = async (project: string) => (await run(sql`select id from inventory_locations where project_id = ${project}`))[0]!.id as string;
async function addProject(name: string) {
  const id = randomUUID();
  await run(sql`insert into projects (id, organization_id, created_by, client_id, name, location, contract_cents, tax_rate, start_date, execution_days) select ${id}, organization_id, 'user', client_id, ${name}, 'Puebla', 100, 0.16, '2026-01-05', 30 from projects where id = ${company.project}`);
  return id;
}

test('a warehouse is created once and changes its name', async () => {
  const id = randomUUID();
  expect(await create('Bodega Norte', id)).toMatchObject({ status: 201, body: { id, name: 'Bodega Norte', kind: 'warehouse', project_id: null, version: 1 } });
  expect((await create('Bodega Norte', id)).status).toBe(200);
  expect((await create('Bodega Sur', id)).status).toBe(409);
  expect((await create(' ')).status).toBe(422);
  expect((await answerOf(PATCH(request('PATCH', { version: 1, name: 'Bodega central' }), on(id)))).body).toMatchObject({ name: 'Bodega central', version: 2 });
  expect((await answerOf(PATCH(request('PATCH', { version: 1, name: 'Otra' }), on(id)))).body.error.code).toBe('VERSION_CONFLICT');
});

test('every project is a place with its current name, while it is open', async () => {
  await create('Bodega Norte');
  await create('Almacén');
  const other = await addProject('Avenida 5');
  expect(await names()).toEqual(['Almacén', 'Bodega Norte', 'Avenida 5', 'Casa de prueba']);
  await run(sql`update projects set name = 'Zaguán' where id = ${other}`);
  expect(await names()).toEqual(['Almacén', 'Bodega Norte', 'Casa de prueba', 'Zaguán']);
  await run(sql`update projects set status = 'suspended' where id = ${other}`);
  expect(await names()).toEqual(['Almacén', 'Bodega Norte', 'Casa de prueba']);
  const first = (await answerOf(GET(request('GET', undefined, '?limit=2')))).body;
  expect(await names(`?limit=2&cursor=${first.next_cursor}`)).toEqual(['Casa de prueba']);
  const id = await placeOf(company.project);
  expect((await answerOf(PATCH(request('PATCH', { version: 1, name: 'Otra' }), on(id)))).body.error.code).toBe('INVALID_TRANSITION');
  expect((await answerOf(archive(request('POST'), on(id)))).status).toBe(409);
});

test('a warehouse with something inside is not archived', async () => {
  const [{ body: { id } }, material, supplier] = [await create('Bodega Norte'), randomUUID(), randomUUID()];
  const status = async () => (await answerOf(archive(request('POST'), on(id)))).status;
  const move = (from: string | null, to: string | null) => run(sql`insert into stock_movements (id, organization_id, created_by, material_id, type, from_location_id, to_location_id, quantity, occurred_on, reason) values (${randomUUID()}, ${company.id}, 'user', ${material}, 'adjustment', ${from}, ${to}, 5, '2026-01-05', 'Conteo')`);
  await run(sql`insert into materials (id, organization_id, created_by, name, unit) values (${material}, ${company.id}, 'user', 'Cemento', 'bulto')`);
  await move(null, id);
  expect(await status()).toBe(409);
  await move(id, null);
  await run(sql`insert into assets (id, organization_id, created_by, name, location_id) values (${randomUUID()}, ${company.id}, 'user', 'Revolvedora', ${id})`);
  expect(await status()).toBe(409);
  await run(sql`update assets set location_id = null where location_id = ${id}`);
  await run(sql`insert into suppliers (id, organization_id, created_by, name) values (${supplier}, ${company.id}, 'user', 'Materiales')`);
  await run(sql`insert into purchase_orders (id, organization_id, created_by, supplier_id, location_id, status) values (${randomUUID()}, ${company.id}, 'user', ${supplier}, ${id}, 'approved')`);
  expect(await status()).toBe(409);
  await run(sql`update purchase_orders set status = 'received' where location_id = ${id}`);
  expect(await status()).toBe(200);
  expect([(await names()).includes('Bodega Norte'), await names('?archived=true')]).toEqual([false, ['Bodega Norte']]);
  await answerOf(unarchive(request('POST'), on(id)));
  expect(await names()).toContain('Bodega Norte');
});

test('people see the warehouses and only their projects, and the office creates', async () => {
  const other = await placeOf(await addProject('Otra obra'));
  await create('Bodega Norte');
  await as('resident');
  expect(await names()).toEqual(['Bodega Norte', 'Casa de prueba']);
  expect((await answerOf(getOne(request('GET'), on(other)))).status).toBe(404);
  expect((await create('Bodega Sur')).status).toBe(403);
  await as('manager');
  expect((await create('Bodega Sur')).status).toBe(201);
  await as('accountant');
  expect(await names()).toHaveLength(4);
  expect((await create('Otra')).status).toBe(403);
});
