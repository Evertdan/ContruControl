import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { GET as HISTORY, POST } from '@/app/api/inventory/movements/route';
import type { Role } from '@/core/shared/permissions';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { currentIdentity } from '@/lib/server/session';
import { createCompany, signIn } from './fixtures';

vi.mock('@/lib/server/session', () => ({ currentIdentity: vi.fn(async () => null) }));

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
let [company, warehouse, site, second, other, cement, line] = [] as unknown as [Awaited<ReturnType<typeof createCompany>>, string, string, string, string, string, string];
beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  vi.stubEnv('DATABASE_URL', url);
});
beforeEach(async () => {
  company = await createCompany(db);
  other = randomUUID();
  await run(sql`insert into projects (id, organization_id, created_by, client_id, name, location, contract_cents, tax_rate, start_date, execution_days) select ${other}, organization_id, 'user', client_id, 'Segunda obra', location, 100, 0.16, start_date, 30 from projects where id = ${company.project}`);
  const placeOf = async (project: string) => (await run(sql`select id from inventory_locations where project_id = ${project}`))[0]!.id as string;
  [site, second] = [await placeOf(company.project), await placeOf(other)];
  warehouse = await add('inventory_locations', { name: 'Bodega central', kind: 'warehouse' });
  cement = await add('materials', { name: 'Cemento gris', unit: 'bulto', category: 'Básicos', last_cost_cents: 185_00 });
  line = await add('budget_categories', { project_id: company.project, name: 'Cimentación' });
  await as('manager');
  await send({ type: 'adjustment', location_id: warehouse, counted_quantity: '60', reason: 'Primer conteo' });
});
afterAll(() => db.$client.end());

const as = async (role: Role, projects = [company.project, other]) => { const session = await signIn(company, role, projects); vi.mocked(currentIdentity).mockResolvedValue(session); return session; };
const run = async (query: ReturnType<typeof sql>) => (await company.run((tx) => tx.execute(query))).rows;
async function add(table: string, fields: Record<string, unknown>): Promise<string> {
  const id = randomUUID();
  const all = { id, organization_id: company.id, created_by: 'user', ...fields };
  await run(sql`insert into ${sql.identifier(table)} (${sql.join(Object.keys(all).map((name) => sql.identifier(name)), sql`, `)}) values (${sql.join(Object.values(all).map((value) => sql`${value}`), sql`, `)})`);
  return id;
}
/** Sends a movement of cement. */
async function send(body: Record<string, unknown>) {
  const answer = await POST(new Request('https://app.test/', { method: 'POST', body: JSON.stringify({ id: randomUUID(), material_id: cement, ...body }) }));
  return { status: answer.status, body: await answer.json() };
}
const transfer = (from: string, to: string, quantity: string, more = {}) => ({ type: 'transfer', from_location_id: from, to_location_id: to, quantity, carried_by: 'Luis Hernández', ...more });
const use = (quantity: string, more = {}) => ({ type: 'consumption', location_id: site, quantity, budget_category_id: line, ...more });
const costs = () => run(sql`select p.name as project, c.name as line, e.amount_cents::int as cents, e.category from cost_entries e join projects p on p.id = e.project_id left join budget_categories c on c.id = e.budget_category_id order by e.created_at, e.amount_cents`);
const levels = async () => Object.fromEntries((await run(sql`select coalesce(p.name, l.name) as name, trim_scale(s.quantity)::text as quantity from material_stock s join inventory_locations l on l.id = s.location_id left join projects p on p.id = l.project_id order by 1`)).map(({ name, quantity }) => [name, quantity]));

test('material from a warehouse is charged to the project once, and using it there costs nothing more', async () => {
  expect(await costs()).toEqual([]);
  const { status, body } = await send(transfer(warehouse, site, '20', { budget_category_id: line }));
  expect(status).toBe(201);
  expect(body.stock).toMatchObject({ quantity: '60', places: [{ name: 'Casa de prueba', quantity: '20' }, { name: 'Bodega central', quantity: '40' }] });
  expect((await send(use('8.5', { notes: 'Losa' }))).body.stock.quantity).toBe('51.5');
  expect(await levels()).toEqual({ 'Bodega central': '40', 'Casa de prueba': '11.5' });
  expect(await costs()).toEqual([{ project: 'Casa de prueba', line: 'Cimentación', cents: 20 * 185_00, category: 'materials' }]);
  const { data } = await (await HISTORY(new Request('https://app.test/'))).json();
  expect(data.map(({ type, reason, from_name, to_name }: Record<string, string>) => [type, reason, from_name, to_name])).toEqual([['consumption', 'Losa', 'Casa de prueba', null], ['transfer', 'Luis Hernández', 'Bodega central', 'Casa de prueba'], ['adjustment', 'Primer conteo', null, 'Bodega central']]);
  expect((await run(sql`select summary from audit_log where action like 'inventory.%' order by created_at`)).map(({ summary }) => summary)).toEqual(['Ajustó Cemento gris en Bodega central: contó 60 bultos.', 'Trasladó 20 bultos de Cemento gris, de Bodega central a Casa de prueba.', 'Usó 8.5 bultos de Cemento gris en Casa de prueba.']);
});

test('what goes back to the warehouse, or to another project, is given back to the one that paid', async () => {
  await send(transfer(warehouse, site, '20', { budget_category_id: line }));
  await send(transfer(site, warehouse, '5', { budget_category_id: line }));
  await send(transfer(site, second, '3'));
  const all = await costs();
  expect(all).toHaveLength(4);
  expect(all).toEqual(expect.arrayContaining([
    { project: 'Casa de prueba', line: 'Cimentación', cents: 20 * 185_00, category: 'materials' }, { project: 'Casa de prueba', line: 'Cimentación', cents: -5 * 185_00, category: 'materials' },
    { project: 'Casa de prueba', line: null, cents: -3 * 185_00, category: 'materials' }, { project: 'Segunda obra', line: null, cents: 3 * 185_00, category: 'materials' }]));
  expect(await levels()).toEqual({ 'Bodega central': '45', 'Casa de prueba': '12', 'Segunda obra': '3' });
  expect((await run(sql`select summary from audit_log where entity_type = 'stock_movement' and summary like '%otra obra%' order by project_id = ${other}`)).map(({ summary }) => summary)).toEqual(['Trasladó 3 bultos de Cemento gris, de Casa de prueba a otra obra.', 'Trasladó 3 bultos de Cemento gris, de otra obra a Segunda obra.']);
});

test('what leaves a project is taken from the line that the person says, and without one from none', async () => {
  const roof = await add('budget_categories', { project_id: other, name: 'Losa' });
  await send(transfer(warehouse, site, '20', { budget_category_id: line }));
  const back = { id: randomUUID(), ...transfer(site, warehouse, '5', { from_budget_category_id: line }) };
  expect([(await send(back)).status, (await send(back)).status, (await send({ ...back, from_budget_category_id: null })).status]).toEqual([201, 200, 409]);
  await send(transfer(site, second, '3', { from_budget_category_id: line, budget_category_id: roof }));
  await send(transfer(site, second, '1', { budget_category_id: roof }));
  expect((await costs()).map(({ project, line: name, cents }) => [project, name, (cents as number) / 185_00])).toEqual([
    ['Casa de prueba', 'Cimentación', 20], ['Casa de prueba', 'Cimentación', -5], ['Casa de prueba', 'Cimentación', -3], ['Segunda obra', 'Losa', 3], ['Casa de prueba', null, -1], ['Segunda obra', 'Losa', 1]]);
  const [stranger, foreign] = [await createCompany(db), randomUUID()];
  await stranger.run((tx) => tx.execute(sql`insert into budget_categories (id, organization_id, created_by, project_id, name) values (${foreign}, ${stranger.id}, 'user', ${stranger.project}, 'Ajena')`));
  const wrong = { from_budget_category_id: 'Elige una partida de la obra de donde sale.' };
  for (const body of [transfer(site, warehouse, '1', { from_budget_category_id: roof }), transfer(site, warehouse, '1', { from_budget_category_id: foreign }), transfer(warehouse, site, '1', { from_budget_category_id: line })]) expect((await send(body)).body.error.fields).toEqual(wrong);
});

test('a count saves only the difference, up or down, with its reason and no cost', async () => {
  expect((await send({ type: 'adjustment', location_id: warehouse, counted_quantity: '59', reason: 'Dañado' })).body.stock.quantity).toBe('59');
  expect((await send({ type: 'adjustment', location_id: warehouse, counted_quantity: '61.25', reason: 'Error de captura' })).body.stock.quantity).toBe('61.25');
  expect(await run(sql`select trim_scale(quantity)::text as quantity, to_location_id is null as is_less, trim_scale(counted_quantity)::text as counted from stock_movements where reason <> 'Primer conteo' order by created_at`)).toEqual([{ quantity: '1', is_less: true, counted: '59' }, { quantity: '2.25', is_less: false, counted: '61.25' }]);
  expect((await send({ type: 'adjustment', location_id: warehouse, counted_quantity: '61.25', reason: 'Conteo' })).body.error.fields).toEqual({ counted_quantity: 'Es lo mismo que dice el sistema.' });
  expect((await send({ type: 'adjustment', location_id: warehouse, counted_quantity: '1', reason: 'Conteo', occurred_on: '2026-01-02' })).status).toBe(422);
  expect(await costs()).toEqual([]);
  await send(use('4'));
  expect((await send({ type: 'adjustment', location_id: site, counted_quantity: '0', reason: 'Conteo' })).status).toBe(201);
  expect((await levels())['Casa de prueba']).toBe('0');
});

test('the same movement sent again is saved once, and two at the same time both count', async () => {
  const body = { id: randomUUID(), ...transfer(warehouse, site, '20') };
  expect((await Promise.all([send(body), send(body)])).map(({ status }) => status).sort()).toEqual([200, 201]);
  expect((await send({ ...body, quantity: '21' })).body.error.code).toBe('IDEMPOTENCY_CONFLICT');
  const count = { id: randomUUID(), type: 'adjustment', location_id: warehouse, counted_quantity: '39', reason: 'Dañado' };
  expect([(await send(count)).status, (await send(count)).status, (await send({ ...count, counted_quantity: '38' })).status]).toEqual([201, 200, 409]);
  await Promise.all([send(transfer(warehouse, site, '30')), send(transfer(site, warehouse, '1')), send(transfer(warehouse, site, '30'))]);
  expect(await levels()).toEqual({ 'Bodega central': '-20', 'Casa de prueba': '79' });
  expect((await costs()).reduce((sum, { cents }) => sum + (cents as number), 0)).toBe(79 * 185_00);
});

test('a movement needs its data, and places and lines that go together', async () => {
  const fields = async (body: Record<string, unknown>) => (await send(body)).body.error.fields;
  expect(await fields(transfer(warehouse, site, '0', { carried_by: '' }))).toEqual({ quantity: 'Escribe una cantidad mayor a cero.', carried_by: 'Escribe quién lo lleva.' });
  expect(await fields(transfer(warehouse, warehouse, '1'))).toEqual({ to_location_id: 'Elige un lugar distinto.' });
  expect(await fields(use('1', { location_id: warehouse, budget_category_id: null }))).toEqual({ location_id: 'Este material está en una bodega. Trasládalo primero a la obra.' });
  expect(await fields(transfer(warehouse, second, '1', { budget_category_id: line }))).toEqual({ budget_category_id: 'Elige una partida de esta obra.' });
  expect(await fields(use('1', { occurred_on: '2999-01-01' }))).toEqual({ occurred_on: 'La fecha no puede ser futura.' });
  expect(await fields({ type: 'theft' })).toEqual({ type: 'Elige qué vas a registrar.' });
  expect((await send(use('1', { material_id: randomUUID() }))).status).toBe(404);
});

test('a stopped project receives nothing after that day, but what it has can leave', async () => {
  await send(transfer(warehouse, site, '20'));
  await run(sql`update projects set status = 'suspended', status_changed_at = '2026-01-20T18:00:00Z' where id = ${company.project}`);
  expect((await send(transfer(warehouse, site, '1'))).body.error.code).toBe('INVALID_TRANSITION');
  expect((await send(transfer(warehouse, site, '1', { occurred_on: '2026-01-20' }))).status).toBe(201);
  expect([(await send(transfer(site, warehouse, '1'))).status, (await send(use('1'))).status]).toEqual([201, 201]);
});

test('each role moves only what it reaches', async () => {
  await as('resident', [company.project]);
  const { status, body } = await send(transfer(warehouse, site, '2'));
  expect([status, 'value_cents' in body.stock]).toEqual([201, false]);
  expect([(await send(use('1'))).status, (await send(transfer(warehouse, second, '1'))).status, (await send({ type: 'adjustment', location_id: site, counted_quantity: '9', reason: 'Conteo' })).status]).toEqual([201, 404, 403]);
  await as('accountant');
  expect((await send(use('1'))).status).toBe(403);
  const id = randomUUID();
  await as('admin');
  await send({ id, ...use('1') });
  company = await createCompany(db);
  await as('admin', []);
  expect([(await send({ id, ...use('1') })).status, (await run(sql`select id from stock_movements`)).length]).toEqual([404, 0]);
});
