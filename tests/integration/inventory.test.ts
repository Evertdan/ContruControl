import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { GET as DASHBOARD } from '@/app/api/dashboard/route';
import { GET as MOVEMENTS } from '@/app/api/inventory/movements/route';
import { GET as STOCK } from '@/app/api/inventory/stock/route';
import { watchAll } from '@/core/notifications/application/watch';
import type { Role } from '@/core/shared/permissions';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { currentIdentity } from '@/lib/server/session';
import { createCompany, signIn } from './fixtures';

vi.mock('@/lib/server/session', () => ({ currentIdentity: vi.fn(async () => null) }));

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
let [company, warehouse, site, hidden, cement, gravel] = [] as unknown as [Awaited<ReturnType<typeof createCompany>>, string, string, string, string, string];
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
  gravel = await add('materials', { name: 'Grava', unit: 'm³', last_cost_cents: 450_00 });
  await add('material_minimums', { material_id: cement, location_id: site, minimum_quantity: 30 });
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
const move = (material: string, from: string | null, to: string | null, quantity: string, day = '2026-01-20') =>
  add('stock_movements', { material_id: material, type: from && to ? 'transfer' : from ? 'consumption' : 'adjustment', from_location_id: from, to_location_id: to, quantity, occurred_on: day, reason: 'Conteo' });
const ask = async (route: typeof STOCK, query = '') => { const answer = await route(new Request(`https://app.test/${query}`)); return { status: answer.status, body: await answer.json() }; };
const stock = async (query = '') => (await ask(STOCK, query)).body;
const names = async (query: string) => (await stock(query)).data.map(({ name }: { name: string }) => name);
const history = async (query = '') => (await ask(MOVEMENTS, query)).body.data;

test('what there is comes from the movements, by place, with its value and its minimum', async () => {
  await move(cement, null, warehouse, '60');
  await move(cement, warehouse, site, '20.5');
  await move(cement, site, null, '8.5');
  const { data, places } = await stock();
  expect(data).toMatchObject([
    { name: 'Cemento gris', unit: 'bulto', quantity: '51.5', value_cents: 51.5 * 185_00, places: [
      { name: 'Casa de prueba', kind: 'project', quantity: '12', minimum_quantity: '30', status: 'low' }, { name: 'Bodega central', kind: 'warehouse', quantity: '39.5', minimum_quantity: null, status: 'enough' }] },
    { name: 'Grava', quantity: '0', value_cents: 0, places: [] },
  ]);
  expect(places).toMatchObject([{ name: 'Casa de prueba', materials: 1, value_cents: 12 * 185_00 }, { name: 'Bodega central', materials: 1, value_cents: 39.5 * 185_00 }]);
});

test('it is filtered by place, material, name and what is running out, page by page', async () => {
  await move(cement, null, site, '12');
  await move(gravel, null, warehouse, '4');
  expect([await names(''), await names(`?location_id=${site}`), await names(`?material_id=${gravel}`), await names('?q=basicos'), await names('?low=true')]).toEqual([['Cemento gris', 'Grava'], ['Cemento gris'], ['Grava'], ['Cemento gris'], ['Cemento gris']]);
  const { next_cursor } = await stock('?limit=1');
  expect(await names(`?limit=1&cursor=${next_cursor}`)).toEqual(['Grava']);
  await run(sql`update materials set archived_at = now()`);
  await move(gravel, warehouse, null, '4');
  expect(await names('')).toEqual(['Cemento gris']);
});

test('the history says what came in, went out or changed place, the newest first', async () => {
  await move(cement, null, warehouse, '60', '2026-01-18');
  await move(cement, warehouse, site, '20', '2026-01-22');
  await move(gravel, null, site, '4', '2026-01-20');
  await move(cement, site, null, '8', '2026-01-26');
  expect((await history()).map((one: Record<string, string>) => [one.material, one.quantity, one.from_name, one.to_name, one.occurred_on])).toEqual([
    ['Cemento gris', '8', 'Casa de prueba', null, '2026-01-26'], ['Cemento gris', '20', 'Bodega central', 'Casa de prueba', '2026-01-22'], ['Grava', '4', null, 'Casa de prueba', '2026-01-20'], ['Cemento gris', '60', null, 'Bodega central', '2026-01-18']]);
  const count = async (query: string) => (await history(query)).length;
  expect([await count('?view=in'), await count('?view=out'), await count('?view=transfer'), await count(`?material_id=${gravel}`), await count(`?location_id=${warehouse}`), await count('?from=2026-01-20&to=2026-01-22')]).toEqual([2, 1, 1, 1, 2, 2]);
  const first = (await ask(MOVEMENTS, '?limit=3')).body;
  expect((await history(`?limit=3&cursor=${first.next_cursor}`)).map(({ quantity }: { quantity: string }) => quantity)).toEqual(['60']);
});

test('a filter that cannot be read is refused', async () => {
  for (const query of ['?location_id=x', '?material_id=x', '?low=maybe']) expect((await ask(STOCK, query)).status).toBe(422);
  for (const query of ['?view=theft', '?from=yesterday', '?location_id=x']) expect((await ask(MOVEMENTS, query)).status).toBe(422);
});

test('a limited person sees the warehouses and their projects, without the name of another', async () => {
  await move(cement, null, warehouse, '60');
  await move(cement, warehouse, hidden, '10');
  await move(cement, null, hidden, '7');
  expect((await stock()).data[0]).toMatchObject({ quantity: '50', places: [{ name: 'Casa de prueba', quantity: '0' }, { name: 'Bodega central' }] });
  expect((await stock(`?location_id=${hidden}`)).data).toEqual([]);
  expect((await history('?view=transfer'))[0]).toMatchObject({ from_name: 'Bodega central', to_location_id: null, to_name: null });
  expect([(await history()).length, (await history(`?location_id=${hidden}`)).length]).toEqual([2, 0]);
  await as('resident');
  const seen = await stock();
  expect([seen.data[0], seen.places[0]].map((one) => 'value_cents' in one)).toEqual([false, false]);
  await as('accountant');
  expect((await stock()).data[0]).toMatchObject({ quantity: '67', value_cents: 67 * 185_00 });
  company = await createCompany(db);
  await as('admin');
  expect([(await stock()).data, await history()]).toEqual([[], []]);
});

test('a negative stock tells the manager, and closes when it is solved', async () => {
  const [{ userId: resident }, { userId: manager }] = [await as('resident'), await as('manager')];
  await move(cement, warehouse, null, '3');
  await move(gravel, hidden, null, '3');
  expect((await stock()).data[0]).toMatchObject({ quantity: '-3', value_cents: 0, places: [{ status: 'low' }, { status: 'negative' }] });
  const told = async () => { await watchAll(db, [company.id]); return run(sql`select user_id, title, body, severity, resolved_at is not null as ended from notifications where title = 'Existencia negativa' and user_id in (${resident}, ${manager})`); };
  const notice = { user_id: manager, title: 'Existencia negativa', body: 'Cemento gris · -3 bultos en Bodega central', severity: 'warning' };
  expect(await told()).toEqual([{ ...notice, ended: false }]);
  await move(cement, site, null, '2');
  const seen = (await (await DASHBOARD(new Request(`https://app.test/?project_id=${company.project}`))).json()).attention.items.filter(({ kind }: { kind: string }) => kind === 'stock');
  expect(seen).toMatchObject([{ id: cement, title: 'Cemento gris · -2 bultos en Casa de prueba' }]);
  await move(cement, null, warehouse, '3');
  await move(cement, null, site, '2');
  expect(await told()).toEqual([{ ...notice, ended: true }]);
});
