import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { GET as getOne, PATCH } from '@/app/api/purchase-orders/[id]/route';
import { GET, POST } from '@/app/api/purchase-orders/route';
import type { Role } from '@/core/shared/permissions';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { currentIdentity } from '@/lib/server/session';
import { createCompany, signIn } from './fixtures';

vi.mock('@/lib/server/session', () => ({ currentIdentity: vi.fn(async () => null) }));

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
let [company, supplier, warehouse, site, part, cement, gravel] = [] as unknown as [Awaited<ReturnType<typeof createCompany>>, string, string, string, string, string, string];
beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  vi.stubEnv('DATABASE_URL', url);
});
beforeEach(async () => {
  company = await createCompany(db);
  supplier = await add('suppliers', { name: 'Materiales del Centro', credit_days: 15 });
  warehouse = await add('inventory_locations', { name: 'Bodega Norte', kind: 'warehouse' });
  site = (await run(sql`select id from inventory_locations where project_id = ${company.project}`))[0]!.id as string;
  part = await add('budget_categories', { project_id: company.project, name: 'Cimentación' });
  cement = await product('Cemento gris 50 kg', 'bulto', 185_00);
  gravel = await product('Grava 3/4', 'm³', 450_00);
  await as('admin');
});
afterAll(() => db.$client.end());

const as = async (role: Role, projects = [company.project]) => vi.mocked(currentIdentity).mockResolvedValue(await signIn(company, role, projects));
const run = async (query: ReturnType<typeof sql>) => (await company.run((tx) => tx.execute(query))).rows;
async function add(table: string, fields: Record<string, unknown>) {
  const id = randomUUID();
  const all = Object.entries({ id, organization_id: company.id, created_by: 'user', ...fields });
  await run(sql`insert into ${sql.identifier(table)} (${sql.join(all.map(([name]) => sql.identifier(name)), sql`, `)}) values (${sql.join(all.map(([, value]) => sql`${value}`), sql`, `)})`);
  return id;
}
const product = (name: string, unit: string, current_price_cents: number, supplier_id = supplier) => add('products', { supplier_id, name, unit, current_price_cents });
const request = (method: string, body?: unknown, query = '') => new Request(`https://app.test/${query}`, { method, body: body === undefined ? undefined : JSON.stringify(body) });
const on = (id: string) => ({ params: Promise.resolve({ id }) });
const answerOf = async (response: Promise<Response>) => { const answer = await response; return { status: answer.status, body: await answer.json() }; };
const line = (product_id: string, quantity: string, fields = {}) => ({ id: randomUUID(), product_id, quantity, budget_category_id: part, ...fields });
const draft = (fields = {}) => ({ supplier_id: supplier, location_id: site, required_date: '2026-01-30', notes: null, items: [line(cement, '50'), line(gravel, '5')], ...fields });
const create = (fields = {}, id: string = randomUUID()) => answerOf(POST(request('POST', { id, ...draft(fields) })));
const edit = (id: string, version: number, body: object) => answerOf(PATCH(request('PATCH', { version, ...body }), on(id)));
const list = async (query = '') => (await answerOf(GET(request('GET', undefined, query)))).body;

test('an order takes the prices of the catalog and keeps them', async () => {
  const [id, asked] = [randomUUID(), draft()];
  const { body } = await create(asked, id);
  expect(body).toMatchObject({ status: 'draft', folio: null, project_id: company.project, place_name: 'Casa de prueba', supplier: { name: 'Materiales del Centro', credit_days: 15 }, tax_rate: '0.16', subtotal_cents: 11_500_00, tax_cents: 1_840_00, total_cents: 13_340_00 });
  expect(body.items).toMatchObject([{ product_name: 'Cemento gris 50 kg', unit: 'bulto', quantity: '50', unit_price_cents: 185_00, total_cents: 9_250_00, budget_category: 'Cimentación', received_quantity: '0' }, { product_name: 'Grava 3/4', total_cents: 2_250_00 }]);
  await run(sql`update products set current_price_cents = 20000, name = 'Otro nombre' where id = ${cement}`);
  expect((await create(asked, id)).status).toBe(200);
  expect((await create({ ...asked, notes: 'Antes de las 10' }, id)).status).toBe(409);
  expect((await answerOf(getOne(request('GET'), on(id)))).body.items[0]).toMatchObject({ product_name: 'Cemento gris 50 kg', unit_price_cents: 185_00 });
  const { body: edited } = await edit(id, body.version, { ...asked, items: [asked.items[1], { ...asked.items[0], quantity: '10' }, line(cement, '1')] });
  expect(edited.items.map((one: { product_name: string; unit_price_cents: number }) => [one.product_name, one.unit_price_cents])).toEqual([['Grava 3/4', 450_00], ['Cemento gris 50 kg', 185_00], ['Otro nombre', 200_00]]);
  expect(edited.subtotal_cents).toBe(2_250_00 + 1_850_00 + 200_00);
  expect((await edit(id, body.version, asked)).body.error.code).toBe('VERSION_CONFLICT');
});

test('a price that was written is the one that stays, and the catalog does not change', async () => {
  const { body } = await create({ items: [line(cement, '2.5', { unit_price_cents: 180_00 })] });
  expect(body).toMatchObject({ subtotal_cents: 450_00, tax_cents: 72_00 });
  expect(await run(sql`select current_price_cents::int as price from products where id = ${cement}`)).toEqual([{ price: 185_00 }]);
});

test('each line has a product of the supplier and a category of the project', async () => {
  const foreign = await product('Varilla', 'pza', 95_00, await add('suppliers', { name: 'Ferretería López' }));
  const { status, body } = await create({ items: [line(foreign, '1'), line(cement, '1', { budget_category_id: null }), line(cement, '0')] });
  expect([status, Object.keys(body.error.fields)]).toEqual([422, ['items.2.quantity']]);
  const wrong = await create({ items: [line(foreign, '1'), line(cement, '1', { budget_category_id: null })] });
  expect(wrong.body.error.fields).toEqual({ 'items.0.product_id': 'Elige un material de este proveedor.', 'items.1.budget_category_id': 'Elige una partida de esta obra.' });
  expect((await create({ location_id: warehouse })).body.error.fields['items.0.budget_category_id']).toBe('Un pedido para bodega no lleva partida.');
  expect(await create({ location_id: warehouse, items: [line(cement, '1', { budget_category_id: null })] })).toMatchObject({ status: 201, body: { project_id: null, place_name: 'Bodega Norte' } });
  expect(await create({ items: [] })).toMatchObject({ status: 201, body: { total_cents: 0 } });
  await run(sql`update projects set status = 'suspended' where id = ${company.project}`);
  expect((await create()).body.error.code).toBe('INVALID_TRANSITION');
});

test('what is archived is not ordered again, but stays where it was', async () => {
  const asked = draft();
  const { body } = await create(asked);
  await run(sql`update products set archived_at = now() where id = ${cement}`);
  expect((await create()).body.error.fields).toEqual({ 'items.0.product_id': 'Elige un material de este proveedor.' });
  expect((await edit(body.id, body.version, asked)).status).toBe(200);
  await run(sql`update suppliers set archived_at = now() where id = ${supplier}`);
  expect((await create({ items: [] })).body.error.code).toBe('INVALID_TRANSITION');
});

test('people order for their projects and the warehouses, and a resident edits only their own', async () => {
  const { body: theirs } = await create();
  const { body: stored } = await create({ location_id: warehouse, items: [] });
  await as('resident');
  const { body: own } = await create();
  expect((await edit(own.id, own.version, draft({ items: [] }))).status).toBe(200);
  expect([(await edit(theirs.id, theirs.version, draft())).status, (await edit(stored.id, stored.version, draft())).status]).toEqual([403, 403]);
  await as('manager', []);
  expect((await list()).data.map(({ id }: { id: string }) => id)).toEqual([stored.id]);
  expect([(await answerOf(getOne(request('GET'), on(own.id)))).status, (await create()).status, (await answerOf(GET(request('GET', undefined, `?project_id=${company.project}`)))).status]).toEqual([404, 404, 404]);
  await as('accountant');
  expect([(await list()).data.length, (await create()).status]).toEqual([3, 403]);
});

test('the list goes by status, from the newest', async () => {
  const [one, two, three] = [(await create()).body.id, (await create()).body.id, (await create()).body.id];
  await run(sql`update purchase_orders set status = 'partial', folio = 'PED-2026-0044' where id = ${two}`);
  await run(sql`update purchase_orders set status = 'pending_approval' where id = ${three}`);
  const ids = async (query: string) => (await list(query)).data.map(({ id }: { id: string }) => id);
  const page = await list('?limit=2');
  expect(page).toMatchObject({ data: [{ id: three }, { id: two, supplier: 'Materiales del Centro', total_cents: 13_340_00 }], counts: { pending_approval: 1, to_receive: 1 } });
  expect(await ids(`?limit=2&cursor=${page.next_cursor}`)).toEqual([one]);
  expect([await ids('?status=to_receive'), await ids('?status=draft'), await ids('?q=0044'), await ids(`?supplier_id=${randomUUID()}`)]).toEqual([[two], [one], [two], []]);
  expect((await edit(two, (await answerOf(getOne(request('GET'), on(two)))).body.version, draft())).body.error.code).toBe('INVALID_TRANSITION');
});
