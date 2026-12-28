import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { POST as EXPORT } from '@/app/api/exports/route';
import { DELETE, GET, PATCH } from '@/app/api/simulations/[id]/route';
import { GET as LIST, POST } from '@/app/api/simulations/route';
import type { Role } from '@/core/shared/permissions';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { currentIdentity } from '@/lib/server/session';
import { createCompany, signIn } from './fixtures';
import { startStorage } from './storage';

vi.mock('@/lib/server/session', () => ({ currentIdentity: vi.fn(async () => null) }));

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
let files: Awaited<ReturnType<typeof startStorage>>;
let company: Awaited<ReturnType<typeof createCompany>>;
beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  files = await startStorage();
  for (const [name, value] of Object.entries({ DATABASE_URL: url, ...files.variables })) vi.stubEnv(name, value);
});
beforeEach(async () => {
  company = await createCompany(db);
  await as('manager');
});
afterAll(async () => { await db.$client.end(); files?.stop(); });

const as = async (role: Role, where = company) => vi.mocked(currentIdentity).mockResolvedValue(await signIn(where, role));
const request = (method: string, body?: unknown, query = '') => new Request(`https://app.test/?${query}`, { method, body: body === undefined ? undefined : JSON.stringify(body) });
const on = (id: string) => ({ params: Promise.resolve({ id }) });
const read = async (answer: Response) => ({ status: answer.status, body: answer.status === 204 ? null : await answer.json() });
const line = (description: string, quantity: string, unit: string, unit_cost_cents: number) => ({ description, quantity, unit, unit_cost_cents });
const grill = { name: 'Parrilla de block', price_cents: 5_000_00, target_margin: '0.25', items: [line('Mano de obra', '2', 'jornales', 400_00), line('Block 15×20×40', '150', 'pza', 12_00), line('Cemento gris 50 kg', '8', 'bultos', 180_00), line('Flete', '1', 'viaje', 200_00)] };
const save = async (more = {}) => read(await POST(request('POST', { id: randomUUID(), ...grill, ...more })));
const get = async (id: string) => read(await GET(request('GET'), on(id)));
const edit = async (id: string, body: object) => read(await PATCH(request('PATCH', body), on(id)));
const remove = async (id: string, version: number) => read(await DELETE(request('DELETE', undefined, `version=${version}`), on(id)));
const list = async (query = '') => read(await LIST(request('GET', undefined, query)));

test('a simulation says its margin over the sale, and how to reach the wanted one', async () => {
  const { status, body } = await save();
  expect(status).toBe(201);
  expect(body).toMatchObject({ name: 'Parrilla de block', description: null, target_margin: '0.25', quote_id: null, version: 1, cost_cents: 4_240_00 });
  expect(body.result).toEqual({ cost_cents: 4_240_00, profit_cents: 760_00, margin_bp: 1520, level: 'good', reaches_target: false, suggested_price_cents: 5_653_34, max_cost_cents: 3_750_00 });
  expect(body.items.map(({ description, total_cents }: Record<string, unknown>) => [description, total_cents])).toEqual([['Mano de obra', 800_00], ['Block 15×20×40', 1_800_00], ['Cemento gris 50 kg', 1_440_00], ['Flete', 200_00]]);
  expect((await get(body.id)).body).toEqual(body);
});

test('the same one twice is saved once, and a price below the cost can be simulated', async () => {
  const id = randomUUID();
  expect((await Promise.all([save({ id }), save({ id })])).map(({ status }) => status).sort()).toEqual([200, 201]);
  expect((await save({ id, items: grill.items.slice(1) })).body.error.code).toBe('IDEMPOTENCY_CONFLICT');
  expect((await save({ price_cents: 4_000_00 })).body.result).toMatchObject({ profit_cents: -240_00, margin_bp: -600, level: 'danger' });
});

test('each field is checked', async () => {
  expect((await save({ price_cents: 0, target_margin: '1', items: [] })).body.error.fields).toEqual({ price_cents: 'Escribe el precio.', target_margin: 'El margen debe ser menor a 100 %.', items: 'Agrega al menos un costo.' });
  expect((await save({ items: [line('Flete', '0', '', -1)] })).body.error.fields).toMatchObject({ 'items.0.quantity': 'Escribe una cantidad.', 'items.0.unit': 'Escribe la unidad.', 'items.0.unit_cost_cents': 'Escribe un costo de cero o más.' });
  expect((await save({ items: [line('Flete', '99999999', 'viaje', 100_000_000_00)] })).body.error.fields).toEqual({ items: 'Revisa los costos: suman demasiado.' });
});

test('it is edited with its costs, without losing what somebody else changed', async () => {
  const { body: { id } } = await save();
  const cheaper = { ...grill, version: 1, price_cents: 5_653_34 };
  expect((await edit(id, cheaper)).body).toMatchObject({ version: 2, result: { reaches_target: true } });
  const late = await edit(id, { ...cheaper, name: 'Otra' });
  expect([late.status, late.body.error.code, late.body.error.current?.items?.length]).toEqual([409, 'VERSION_CONFLICT', 4]);
  const only = await edit(id, { ...cheaper, version: 2, items: [grill.items[0]] });
  expect(only.body).toMatchObject({ version: 3, cost_cents: 800_00, items: [{ description: 'Mano de obra' }] });
});

test('it is deleted with its costs, and its activity stays', async () => {
  const { body: { id } } = await save();
  expect((await remove(id, 2)).body.error.code).toBe('VERSION_CONFLICT');
  expect((await remove(id, 1)).status).toBe(204);
  expect([(await get(id)).status, (await remove(id, 1)).status]).toEqual([404, 404]);
  const { rows } = await company.run((tx) => tx.execute(sql`select (select count(*)::int from cost_simulation_items) as items, (select summary from audit_log where entity_id = ${id} order by created_at desc limit 1) as summary`));
  expect(rows).toEqual([{ items: 0, summary: 'Eliminó la simulación Parrilla de block.' }]);
});

test('the list has the margin of each one, in pages', async () => {
  await save();
  await save({ name: 'Losa de concreto', price_cents: 12_500_00, items: [line('Losa', '1', 'pza', 9_375_00)] });
  await save({ name: 'Muro de tabique', price_cents: 8_200_00, items: [line('Muro', '1', 'pza', 6_396_00)] });
  const { body } = await list('limit=2');
  expect(body.data.map(({ name, margin_bp }: Record<string, unknown>) => [name, margin_bp])).toEqual([['Losa de concreto', 2500], ['Muro de tabique', 2200]]);
  expect((await list(`limit=2&cursor=${body.next_cursor}`)).body).toMatchObject({ data: [{ name: 'Parrilla de block', margin_bp: 1520 }], next_cursor: null });
  expect((await list('q=TABIQUE')).body.data).toHaveLength(1);
});

test('only the company sees them, and only its admin and its manager', async () => {
  const { body: { id } } = await save();
  for (const role of ['resident', 'accountant'] as const) {
    await as(role);
    expect([(await list()).status, (await get(id)).status, (await save()).status, (await edit(id, {})).status, (await remove(id, 1)).status], role).toEqual([403, 403, 403, 403, 403]);
  }
  await as('admin', await createCompany(db));
  expect([(await list()).body.data, (await get(id)).status, (await save({ id })).body.error.code]).toEqual([[], 404, 'IDEMPOTENCY_CONFLICT']);
});

test('two or more are compared and exported, for internal use', async () => {
  const [slab, wall] = [await save({ name: 'Losa de concreto', price_cents: 12_500_00, items: [line('Losa', '1', 'pza', 9_375_00)] }), await save({ name: 'Muro de tabique', price_cents: 8_200_00, items: [line('Muro', '1', 'pza', 6_396_00)] })].map(({ body }) => body.id);
  await save();
  const ask = (format: string, ids: string[]) => EXPORT(new Request('https://app.test/', { method: 'POST', body: JSON.stringify({ type: 'simulations', format, filters: { ids: ids.join(',') } }) }));
  expect((await (await ask('csv', [wall, slab])).text()).trim().split('\r\n')).toEqual(['Simulación,Costo,Precio,Ganas,Margen %,Meta %', 'Losa de concreto,9375.00,12500.00,3125.00,25,25', 'Muro de tabique,6396.00,8200.00,1804.00,22,25']);
  expect((await ask('xlsx', [wall, slab])).status).toBe(200);
  expect((await ask('pdf', [wall, slab])).status).toBe(202);
  expect((await ask('csv', [slab])).status).toBe(422);
  expect((await ask('csv', [slab, randomUUID()])).status).toBe(404);
  await as('accountant');
  expect((await ask('csv', [wall, slab])).status).toBe(403);
});
