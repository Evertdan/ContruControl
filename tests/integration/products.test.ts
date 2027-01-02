import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { POST as archive } from '@/app/api/products/[id]/archive/route';
import { POST as setPrice } from '@/app/api/products/[id]/prices/route';
import { GET as getOne, PATCH } from '@/app/api/products/[id]/route';
import { POST as unarchive } from '@/app/api/products/[id]/unarchive/route';
import { GET, POST } from '@/app/api/products/route';
import type { Role } from '@/core/shared/permissions';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { currentIdentity } from '@/lib/server/session';
import { createCompany, signIn } from './fixtures';

vi.mock('@/lib/server/session', () => ({ currentIdentity: vi.fn(async () => null) }));

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
let company: Awaited<ReturnType<typeof createCompany>>;
let supplier: string;
beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  vi.stubEnv('DATABASE_URL', url);
});
beforeEach(async () => { company = await createCompany(db); supplier = await addSupplier('Materiales del Centro'); await as('admin'); });
afterAll(() => db.$client.end());

const as = async (role: Role) => { const identity = await signIn(company, role, [company.project]); vi.mocked(currentIdentity).mockResolvedValue(identity); return identity; };
const run = async (query: ReturnType<typeof sql>) => (await company.run((tx) => tx.execute(query))).rows;
async function addSupplier(name: string, archived = false) {
  const id = randomUUID();
  await run(sql`insert into suppliers (id, organization_id, created_by, name, archived_at) values (${id}, ${company.id}, 'user', ${name}, ${archived ? sql`now()` : null})`);
  return id;
}
async function addMaterial(unit = 'bulto') {
  const id = randomUUID();
  await run(sql`insert into materials (id, organization_id, created_by, name, unit) values (${id}, ${company.id}, 'user', 'Cemento gris 50 kg', ${unit})`);
  return id;
}
const request = (method: string, body?: unknown, query = '') => new Request(`https://app.test/${query}`, { method, body: body === undefined ? undefined : JSON.stringify(body) });
const on = (id: string) => ({ params: Promise.resolve({ id }) });
const answerOf = async (response: Promise<Response>) => { const answer = await response; return { status: answer.status, body: await answer.json() }; };
const cement = { name: 'Cemento gris 50 kg', unit: 'bulto', category: 'Cemento', material_id: null };
const create = (fields = {}) => answerOf(POST(request('POST', { id: randomUUID(), supplier_id: supplier, ...cement, price_cents: 170_00, ...fields })));
const price = (id: string, cents: number, priceId = randomUUID()) => answerOf(setPrice(request('POST', { id: priceId, price_cents: cents }), on(id)));
const edit = (id: string, version: number, fields = {}) => answerOf(PATCH(request('PATCH', { version, ...cement, ...fields }), on(id)));
const detail = async (id: string) => (await answerOf(getOne(request('GET'), on(id)))).body;
const list = async (query = '') => (await answerOf(GET(request('GET', undefined, query)))).body.data;

test('each price keeps its date, its author and how much it moved', async () => {
  const id = randomUUID();
  const first = await create({ id });
  const again = await create({ id });
  expect([first.status, again.status, again.body]).toEqual([201, 200, first.body]);
  expect(first.body.priced_on).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  expect((await create({ id, price_cents: 1_00 })).status).toBe(409);
  expect(await list()).toMatchObject([{ supplier: 'Materiales del Centro', current_price_cents: 170_00, change_cents: null }]);
  const { userId } = await as('resident');
  expect((await price(id, 175_00)).status).toBe(201);
  const last = randomUUID();
  await price(id, 185_00, last);
  expect((await price(id, 185_00, last)).status).toBe(200);
  expect((await price(id, 186_00, last)).status).toBe(409);
  const { prices, current_price_cents } = await detail(id);
  expect(current_price_cents).toBe(185_00);
  expect(prices).toMatchObject([{ price_cents: 185_00, change_cents: 10_00, created_by: userId, recorded_at: expect.stringMatching(/^\d{4}-/) }, { price_cents: 175_00, change_cents: 5_00 }, { price_cents: 170_00, change_cents: null }]);
  await as('manager');
  await price(id, 180_00);
  expect(await list()).toMatchObject([{ current_price_cents: 180_00, change_cents: -5_00 }]);
  await price(id, 180_00);
  expect(await list()).toMatchObject([{ current_price_cents: 180_00, change_cents: 0, priced_on: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) }]);
  expect((await price(id, 0)).status).toBe(422);
  expect((await run(sql`select summary from audit_log where action = 'product.write' and summary like 'Actualizó%' order by created_at limit 1`))[0]).toEqual({ summary: 'Actualizó el precio de Cemento gris 50 kg a $175.00.' });
});

test('only a manager or an Admin lowers a price', async () => {
  const { body: { id } } = await create();
  await as('resident');
  const { status, body } = await price(id, 169_99);
  expect([status, body.error]).toMatchObject([403, { code: 'FORBIDDEN', fields: { price_cents: 'Solo un gerente o un Admin puede bajar un precio.' } }]);
  // Nothing of it stays, and the same price or a higher one is still theirs.
  expect(await detail(id)).toMatchObject({ current_price_cents: 170_00, prices: [{ price_cents: 170_00 }] });
  expect([(await price(id, 170_00)).status, (await price(id, 175_00)).status, (await price(id, 174_99)).status]).toEqual([201, 201, 403]);
  for (const [role, cents] of [['manager', 160_00], ['admin', 150_00]] as const) { await as(role); expect((await price(id, cents)).status).toBe(201); }
  // One that was saved is answered as saved, although the price rose since.
  const [resident, mine] = [await as('resident'), randomUUID()];
  await price(id, 155_00, mine);
  await as('admin');
  await price(id, 165_00);
  vi.mocked(currentIdentity).mockResolvedValue(resident);
  expect((await price(id, 155_00, mine)).status).toBe(200);
  expect((await detail(id)).current_price_cents).toBe(165_00);
});

test('two prices at the same time leave the last one as the current', async () => {
  const { body: { id } } = await create();
  await Promise.all([171_00, 172_00, 173_00].map((cents) => price(id, cents)));
  const { prices, current_price_cents } = await detail(id);
  expect([prices.length, prices[0].price_cents]).toEqual([4, current_price_cents]);
});

test('what was already ordered keeps its price', async () => {
  const { body: { id } } = await create();
  const [order, place] = [randomUUID(), randomUUID()];
  await run(sql`insert into inventory_locations (id, organization_id, created_by, name, kind) values (${place}, ${company.id}, 'user', 'Bodega', 'warehouse')`);
  await run(sql`insert into purchase_orders (id, organization_id, created_by, supplier_id, location_id, folio) values (${order}, ${company.id}, 'user', ${supplier}, ${place}, 'PED-1')`);
  await run(sql`insert into purchase_order_items (id, organization_id, created_by, order_id, product_id, product_name, unit, quantity, unit_price_cents, total_cents) values (${randomUUID()}, ${company.id}, 'user', ${order}, ${id}, 'Cemento', 'bulto', 1, 17000, 17000)`);
  await price(id, 185_00);
  expect(await run(sql`select unit_price_cents::int as price from purchase_order_items where order_id = ${order}`)).toEqual([{ price: 170_00 }]);
});

test('a product is of one supplier and shares the unit of its material', async () => {
  const material = await addMaterial();
  expect((await create({ material_id: material, unit: 'ton' })).body.error.fields.unit).toBe('El material Cemento gris 50 kg se mide en bulto.');
  expect((await create({ material_id: randomUUID() })).status).toBe(404);
  expect((await create({ supplier_id: await addSupplier('Cerrado', true) })).status).toBe(409);
  expect(await run(sql`select 1 from products`)).toEqual([]);
  const { body } = await create({ material_id: material });
  expect((await edit(body.id, body.version, { material_id: material, unit: 'ton' })).status).toBe(422);
  const { body: free } = await edit(body.id, body.version, { unit: 'ton' });
  expect(free).toMatchObject({ unit: 'ton', material_id: null, supplier_id: supplier, current_price_cents: 170_00 });
  expect((await edit(body.id, body.version)).body.error.code).toBe('VERSION_CONFLICT');
  const { body: { version } } = await price(body.id, 175_00);
  expect((await edit(body.id, version)).body.error.fields.unit).toMatch(/^Ya hay historial/);
});

test('a product is fuel when somebody says so, and an old screen does not change it', async () => {
  const { body } = await create();
  expect(body.is_fuel).toBe(false);
  const { body: marked } = await edit(body.id, body.version, { is_fuel: true });
  expect(marked.is_fuel).toBe(true);
  const { body: renamed } = await edit(body.id, marked.version, { name: 'Diésel' });
  expect(renamed).toMatchObject({ name: 'Diésel', is_fuel: true });
  expect([(await detail(body.id)).is_fuel, (await list())[0].is_fuel]).toEqual([true, true]);
  expect((await edit(body.id, renamed.version, { is_fuel: false })).body.is_fuel).toBe(false);
  expect((await create({ is_fuel: 'sí' })).status).toBe(422);
  await as('resident');
  const id = randomUUID();
  expect((await create({ id, is_fuel: true })).body.is_fuel).toBe(true);
  expect([(await create({ id, is_fuel: true })).status, (await create({ id })).status]).toEqual([200, 409]);
});

test('the list is of one supplier, and an archived product takes no prices', async () => {
  const { body: { id } } = await create();
  await create({ supplier_id: await addSupplier('Ferretería López'), name: 'Varilla 3/8', unit: 'pza', category: 'Acero' });
  expect(await list(`?supplier_id=${supplier}`)).toMatchObject([{ id }]);
  expect(await list('?q=acero')).toMatchObject([{ name: 'Varilla 3/8' }]);
  const before = randomUUID();
  await price(id, 171_00, before);
  await answerOf(archive(request('POST'), on(id)));
  expect([(await list()).length, (await list('?archived=true')).length]).toEqual([1, 1]);
  expect((await price(id, 175_00)).status).toBe(409);
  expect((await price(id, 171_00, before)).status).toBe(200);
  await answerOf(unarchive(request('POST'), on(id)));
  expect((await price(id, 175_00)).status).toBe(201);
  expect((await detail(id)).prices).toHaveLength(3);
});

test('a resident adds and updates prices but does not edit, and the accountant only sees', async () => {
  await as('resident');
  const { status, body } = await create();
  expect(status).toBe(201);
  expect((await edit(body.id, body.version)).status).toBe(403);
  expect((await answerOf(archive(request('POST'), on(body.id)))).status).toBe(403);
  await as('accountant');
  expect((await detail(body.id)).current_price_cents).toBe(170_00);
  expect([(await create()).status, (await price(body.id, 1_00)).status]).toEqual([403, 403]);
});
