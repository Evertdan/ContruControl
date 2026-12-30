import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { GET as STOCK } from '@/app/api/inventory/stock/route';
import { PUT } from '@/app/api/materials/[id]/minimums/route';
import { GET as MATERIALS } from '@/app/api/materials/route';
import { POST as ORDER } from '@/app/api/purchase-orders/route';
import { watchAll } from '@/core/notifications/application/watch';
import type { Role } from '@/core/shared/permissions';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { currentIdentity } from '@/lib/server/session';
import { createCompany, signIn } from './fixtures';

vi.mock('@/lib/server/session', () => ({ currentIdentity: vi.fn(async () => null) }));

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
let [company, warehouse, site, hidden, cement] = [] as unknown as [Awaited<ReturnType<typeof createCompany>>, string, string, string, string];
beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  vi.stubEnv('DATABASE_URL', url);
});
beforeEach(async () => {
  company = await createCompany(db);
  const other = randomUUID();
  await run(sql`insert into projects (id, organization_id, created_by, client_id, name, location, contract_cents, tax_rate, start_date, execution_days) select ${other}, organization_id, 'user', client_id, 'Obra ajena', location, 100, 0.16, start_date, 30 from projects where id = ${company.project}`);
  const placeOf = async (project: string) => (await run(sql`select id from inventory_locations where project_id = ${project}`))[0]!.id as string;
  [site, hidden] = [await placeOf(company.project), await placeOf(other)];
  warehouse = await add('inventory_locations', { name: 'Bodega central', kind: 'warehouse' });
  cement = await add('materials', { name: 'Cemento gris', unit: 'bulto', category: 'Básicos', last_cost_cents: 185_00 });
  await as('manager');
});
afterAll(() => db.$client.end());

const as = async (role: Role) => { const session = await signIn(company, role, [company.project]); vi.mocked(currentIdentity).mockResolvedValue(session); return session; };
const run = async (query: ReturnType<typeof sql>) => (await company.run((tx) => tx.execute(query))).rows;
async function add(table: string, fields: Record<string, unknown>): Promise<string> {
  const id = randomUUID();
  const all = { id, organization_id: company.id, created_by: 'user', ...fields };
  await run(sql`insert into ${sql.identifier(table)} (${sql.join(Object.keys(all).map((name) => sql.identifier(name)), sql`, `)}) values (${sql.join(Object.values(all).map((value) => sql`${value}`), sql`, `)})`);
  return id;
}
const stockIs = (location: string, quantity: string) => add('stock_movements', { material_id: cement, type: 'adjustment', to_location_id: location, quantity, occurred_on: '2026-01-20', reason: 'Conteo' });
const use = (quantity: string) => add('stock_movements', { material_id: cement, type: 'consumption', from_location_id: site, quantity, occurred_on: '2026-01-21' });
async function minimum(location_id: string, minimum_quantity: string | null, id = cement) {
  const answer = await PUT(new Request('https://app.test/', { method: 'PUT', body: JSON.stringify({ location_id, minimum_quantity }) }), { params: Promise.resolve({ id }) });
  return { status: answer.status, body: await answer.json() };
}
/** What this person has open in their notices of material. */
async function told(userId: string) {
  await watchAll(db, [company.id]);
  return (await run(sql`select title, body, entity_id from notifications where type = 'stock' and user_id = ${userId} and resolved_at is null order by title`)).map(({ title, body, entity_id }) => [title, body, entity_id]);
}

test('a minimum is of a material in a place, and it can be changed or removed', async () => {
  await stockIs(site, '12');
  await stockIs(warehouse, '40');
  expect((await minimum(site, '12.5')).body.stock.places).toMatchObject([{ name: 'Casa de prueba', minimum_quantity: '12.5', status: 'low' }, { name: 'Bodega central', minimum_quantity: null, status: 'enough' }]);
  expect((await minimum(site, '11')).body.stock.places[0]).toMatchObject({ minimum_quantity: '11', status: 'enough' });
  await minimum(site, '11');
  expect((await minimum(site, null)).body.stock.places[0]).toMatchObject({ minimum_quantity: null, status: 'enough' });
  expect((await run(sql`select summary from audit_log where action = 'inventory.adjust' order by created_at`)).map(({ summary }) => summary)).toEqual(['Puso el mínimo de Cemento gris en Casa de prueba: 12.5 bultos.', 'Puso el mínimo de Cemento gris en Casa de prueba: 11 bultos.', 'Quitó el mínimo de Cemento gris en Casa de prueba.']);
});

test('a minimum needs a quantity, a place within reach and a material in use', async () => {
  expect((await minimum(site, '-1')).body.error.fields).toEqual({ minimum_quantity: 'Escribe una cantidad de cero o más.' });
  expect([(await minimum(hidden, '5')).status, (await minimum(site, '5', randomUUID())).status]).toEqual([404, 404]);
  await run(sql`update materials set archived_at = now()`);
  expect((await minimum(site, '5')).body.error.code).toBe('INVALID_TRANSITION');
  expect((await minimum(site, null)).status).toBe(200);
  await as('resident');
  expect((await minimum(site, '5')).status).toBe(403);
});

test('at the minimum, whoever runs the project is told once, and it closes when there is more', async () => {
  const [{ userId: accountant }, { userId: resident }, { userId: manager }] = [await as('accountant'), await as('resident'), await as('manager')];
  await stockIs(site, '31');
  await minimum(site, '30');
  await add('material_minimums', { material_id: cement, location_id: hidden, minimum_quantity: 9 });
  expect(await told(resident)).toEqual([]);
  await use('1');
  const low = ['Material bajo', 'Cemento gris · quedan 30 bultos en Casa de prueba (mínimo 30)', cement];
  expect([await told(resident), await told(manager), await told(accountant)]).toEqual([[low], [low], []]);
  await use('32');
  expect(await told(manager)).toEqual([['Existencia negativa', 'Cemento gris · -2 bultos en Casa de prueba', cement], ['Material bajo', 'Cemento gris · quedan -2 bultos en Casa de prueba (mínimo 30)', cement]]);
  expect(await run(sql`select count(*)::int as count from notifications where user_id = ${resident} and type = 'stock'`)).toEqual([{ count: 1 }]);
  await stockIs(site, '50');
  expect([await told(resident), await told(manager)]).toEqual([[], []]);
});

test('nobody is told of a stopped project nor of an archived material', async () => {
  const { userId } = await as('resident');
  await add('material_minimums', { material_id: cement, location_id: site, minimum_quantity: 5 });
  expect(await told(userId)).toHaveLength(1);
  await run(sql`update projects set status = 'suspended', status_changed_at = now() where id = ${company.project}`);
  expect(await told(userId)).toEqual([]);
  await run(sql`update projects set status = 'active' where id = ${company.project}`);
  await add('material_minimums', { material_id: cement, location_id: warehouse, minimum_quantity: 9 });
  expect((await told(userId)).map(([, body]) => body)).toEqual(['Cemento gris · quedan 0 bultos en Casa de prueba (mínimo 5), quedan 0 bultos en Bodega central (mínimo 9)']);
  await run(sql`update inventory_locations set archived_at = now() where id = ${warehouse}`);
  expect((await told(userId)).map(([, body]) => body)).toEqual(['Cemento gris · quedan 0 bultos en Casa de prueba (mínimo 5)']);
  await run(sql`update materials set archived_at = now()`);
  expect(await told(userId)).toEqual([]);
});

test('from the notice, the resident makes the order of what is missing', async () => {
  const supplier = await add('suppliers', { name: 'Materiales del Centro' });
  const product = await add('products', { supplier_id: supplier, material_id: cement, name: 'Cemento gris 50 kg', unit: 'bulto', current_price_cents: 185_00 });
  await add('product_prices', { product_id: product, price_cents: 185_00 });
  await add('material_minimums', { material_id: cement, location_id: site, minimum_quantity: 30 });
  const line = await add('budget_categories', { project_id: company.project, name: 'Cimentación' });
  await stockIs(site, '12');
  const { userId } = await as('resident');
  const id = (await told(userId))[0]![2];
  const ask = async (route: typeof STOCK, query: string) => (await (await route(new Request(`https://app.test/${query}`))).json()).data;
  const [material] = await ask(STOCK, `?material_id=${id}`);
  const place = material.places.find(({ status }: { status: string }) => status === 'low');
  const { offers } = (await ask(MATERIALS, '?offers=true')).find((one: { id: string }) => one.id === id);
  const missing = String(place.minimum_quantity - place.quantity);
  const answer = await ORDER(new Request('https://app.test/', { method: 'POST', body: JSON.stringify({ id: randomUUID(), supplier_id: offers[0].supplier_id, location_id: place.location_id, items: [{ id: randomUUID(), product_id: offers[0].product_id, quantity: missing, budget_category_id: line }] }) }));
  expect([answer.status, await answer.json()]).toMatchObject([201, { status: 'draft', items: [{ product_name: 'Cemento gris 50 kg', quantity: '18' }] }]);
});
