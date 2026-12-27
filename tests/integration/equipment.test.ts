import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { POST as ARCHIVE } from '@/app/api/equipment/[id]/archive/route';
import { GET as ONE, PATCH } from '@/app/api/equipment/[id]/route';
import { GET as LIST, POST as CREATE } from '@/app/api/equipment/route';
import type { Role } from '@/core/shared/permissions';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { currentIdentity } from '@/lib/server/session';
import { createCompany, signIn } from './fixtures';

vi.mock('@/lib/server/session', () => ({ currentIdentity: vi.fn(async () => null) }));

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
let [company, luis] = [] as unknown as [Awaited<ReturnType<typeof createCompany>>, string];
beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  vi.stubEnv('DATABASE_URL', url);
});
beforeEach(async () => {
  company = await createCompany(db);
  luis = await add('employees', { name: 'Luis Hernández', category: 'Operador', daily_wage_cents: 500_00 });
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
const read = async (answer: Response) => ({ status: answer.status, body: await answer.json() });
const digger = { name: 'Retroexcavadora CAT 320', ownership: 'owned', meter_unit: 'hours', meter_value: '2500', monthly_cost_cents: 40_000_00, monthly_hours: '160', maintenance_interval: '500', fuel_liters_per_hour: '7', fuel_price_cents: 25_00 };
const context = (id: string) => ({ params: Promise.resolve({ id }) });
const create = async (more: Record<string, unknown> = {}) => read(await CREATE(new Request('https://app.test/', { method: 'POST', body: JSON.stringify({ id: randomUUID(), ...digger, operator_employee_id: luis, ...more }) })));
const get = async (id: string) => read(await ONE(new Request('https://app.test/'), context(id)));
const edit = async (id: string, body: object) => read(await PATCH(new Request('https://app.test/', { method: 'PATCH', body: JSON.stringify(body) }), context(id)));
const list = async (query = '') => (await read(await LIST(new Request(`https://app.test/${query}`)))).body;
const names = async (query = '') => (await list(query)).data.map(({ name }: { name: string }) => name);
const { meter_unit: _unit, meter_value: _value, ...editable } = digger;

test('the cost of an hour adds the machine, its operator and its fuel', async () => {
  const { status, body } = await create({ project_id: company.project });
  expect(status).toBe(201);
  expect(body).toMatchObject({ kind: 'machinery', status: 'active', project: 'Casa de prueba', operator: 'Luis Hernández', meter_value: '2500', next_maintenance_meter: '3000', hourly_cost: { base_cents: 250_00, operator_cents: 62_50, fuel_cents: 175_00, total_cents: 487_50 } });
  expect((await get(body.id)).body).toEqual(body);
  expect(await run(sql`select type, project_id, meter_value::int as meter from equipment_events`)).toEqual([{ type: 'assignment', project_id: company.project, meter: 2500 }]);
  expect(await run(sql`select count(*)::int as costs from cost_entries`)).toEqual([{ costs: 0 }]);
});

test('without hours in a month there is no cost, and it is not an error', async () => {
  const { body } = await create({ monthly_hours: '0', meter_unit: 'km', meter_value: '85000', maintenance_interval: '5000', operator_employee_id: null });
  expect(body).toMatchObject({ kind: 'vehicle', project: null, next_maintenance_meter: '90000', hourly_cost: { base_cents: null, operator_cents: 0, fuel_cents: 175_00, total_cents: null } });
});

test('the same request twice registers one, and each field is checked', async () => {
  const id = randomUUID();
  expect((await Promise.all([create({ id }), create({ id })])).map(({ status }) => status).sort()).toEqual([200, 201]);
  expect(await run(sql`select count(*)::int as events from equipment_events`)).toEqual([{ events: 1 }]);
  expect((await create({ id, name: 'Otra' })).body.error.code).toBe('IDEMPOTENCY_CONFLICT');
  expect((await create({ monthly_hours: '800', maintenance_interval: '0', monthly_cost_cents: -1, ownership: 'x' })).body.error.fields).toEqual({
    monthly_hours: 'Revisa este dato: es demasiado grande.', maintenance_interval: 'Escribe cada cuánto lleva servicio.', monthly_cost_cents: 'Escribe un monto de cero o más.', ownership: 'Elige si es propio o rentado.' });
  const gone = await add('employees', { name: 'Ana', category: 'Operador', daily_wage_cents: 400_00, status: 'terminated', terminated_on: '2026-01-10' });
  expect((await create({ operator_employee_id: gone })).body.error.fields).toEqual({ operator_employee_id: 'Elige a alguien que trabaje en la empresa.' });
  await run(sql`update projects set status = 'suspended', status_changed_at = now() where id = ${company.project}`);
  expect((await create({ project_id: company.project })).body.error.code).toBe('INVALID_TRANSITION');
});

test('its data is edited over the current version, but not its meter, place or state', async () => {
  const { body } = await create();
  await run(sql`update employees set status = 'terminated', terminated_on = '2026-01-10' where id = ${luis}`);
  const data = { ...editable, kind: 'machinery', operator_employee_id: luis, monthly_cost_cents: 48_000_00 };
  expect((await edit(body.id, { version: body.version, ...data })).body).toMatchObject({ meter_value: '2500', hourly_cost: { base_cents: 300_00, total_cents: 537_50 } });
  expect((await edit(body.id, { version: body.version, ...data, name: 'Otra' })).body.error.code).toBe('VERSION_CONFLICT');
  expect((await edit(body.id, { version: body.version + 1, ...data, meter_value: '1' })).status).toBe(422);
});

test('the list is filtered, counts each state and leaves out the archived ones', async () => {
  const { body: { id } } = await create({ project_id: company.project });
  await run(sql`update equipment set status = 'failure' where id = ${(await create({ name: 'Camioneta Ford' })).body.id}`);
  expect(await names()).toEqual(['Camioneta Ford', 'Retroexcavadora CAT 320']);
  expect([await names('?q=cat'), await names('?status=failure'), await names(`?project_id=${company.project}`)]).toEqual([['Retroexcavadora CAT 320'], ['Camioneta Ford'], ['Retroexcavadora CAT 320']]);
  const { totals, next_cursor } = await list('?limit=1');
  expect(totals).toEqual({ active: 1, failure: 1, maintenance: 0, inactive: 0, in_transit: 0 });
  expect(await names(`?limit=1&cursor=${next_cursor}`)).toEqual(['Retroexcavadora CAT 320']);
  expect((await ARCHIVE(new Request('https://app.test/', { method: 'POST' }), context(id))).status).toBe(200);
  expect([await names(), await names('?archived=true')]).toEqual([['Camioneta Ford'], ['Retroexcavadora CAT 320']]);
});

test('the resident sees the equipment of their projects without costs, and changes nothing', async () => {
  const { body: mine } = await create({ project_id: company.project });
  const { body: other } = await create({ name: 'Sin obra' });
  await as('resident');
  expect(await list()).toMatchObject({ data: [{ id: mine.id }], totals: { active: 1 } });
  const { body } = await get(mine.id);
  expect(Object.keys(body).filter((name) => /cents|cost|wage/.test(name))).toEqual([]);
  expect([(await get(other.id)).status, (await create()).status, (await edit(mine.id, {})).status]).toEqual([404, 403, 403]);
  await as('accountant');
  expect((await get(other.id)).body.hourly_cost.total_cents).toBe(487_50);
  company = await createCompany(db);
  await as('admin');
  expect((await get(mine.id)).status).toBe(404);
});
