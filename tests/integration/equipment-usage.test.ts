import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { POST as EVENT } from '@/app/api/equipment/[id]/events/route';
import { POST as CREATE } from '@/app/api/equipment/route';
import type { Role } from '@/core/shared/permissions';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { currentIdentity } from '@/lib/server/session';
import { createCompany, signIn } from './fixtures';

vi.mock('@/lib/server/session', () => ({ currentIdentity: vi.fn(async () => null) }));

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
let [company] = [] as unknown as [Awaited<ReturnType<typeof createCompany>>];
beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  vi.stubEnv('DATABASE_URL', url);
});
beforeEach(async () => {
  company = await createCompany(db);
  await as('admin');
});
afterAll(() => db.$client.end());

const as = async (role: Role) => { const session = await signIn(company, role, [company.project]); vi.mocked(currentIdentity).mockResolvedValue(session); return session; };
const run = async (query: ReturnType<typeof sql>) => (await company.run((tx) => tx.execute(query))).rows;
const read = async (answer: Response) => ({ status: answer.status, body: await answer.json() });
const digger = { name: 'Retroexcavadora CAT 320', ownership: 'owned', meter_unit: 'hours', meter_value: '2500', monthly_cost_cents: 40_000_00, monthly_hours: '160', maintenance_interval: '500', fuel_liters_per_hour: '7', fuel_price_cents: 25_00 };
const context = (id: string) => ({ params: Promise.resolve({ id }) });
const create = async (more: Record<string, unknown> = {}) => read(await CREATE(new Request('https://app.test/', { method: 'POST', body: JSON.stringify({ id: randomUUID(), ...digger, operator_employee_id: null, project_id: company.project, ...more }) })));
const work = async (id: string, more = {}) => read(await EVENT(new Request('https://app.test/', { method: 'POST', body: JSON.stringify({ id: randomUUID(), type: 'usage', meter_start: '2500', meter_value: '2508', occurred_on: '2026-01-26', ...more }) }), context(id)));
const charged = () => run(sql`select project_id, budget_category_id, category, amount_cents::int as cents, source_type from cost_entries order by created_at`);
const add = async (table: string, fields: Record<string, unknown>) => {
  const id = randomUUID();
  const all = Object.entries({ id, organization_id: company.id, created_by: 'user', ...fields });
  await run(sql`insert into ${sql.identifier(table)} (${sql.join(all.map(([name]) => sql.identifier(name)), sql`, `)}) values (${sql.join(all.map(([, value]) => sql`${value}`), sql`, `)})`);
  return id;
};

test('eight hours of one of the company charge only its base to the project', async () => {
  const { body: { id } } = await create();
  const line = await add('budget_categories', { project_id: company.project, name: 'Excavación' });
  await as('resident');
  const { status, body } = await work(id, { budget_category_id: line });
  expect([status, body.meter_value]).toEqual([201, '2508']);
  expect(JSON.stringify(body)).not.toContain('cost');
  expect(await charged()).toEqual([{ project_id: company.project, budget_category_id: line, category: 'tools', cents: 2_000_00, source_type: 'equipment_event' }]);
  expect(await run(sql`select count(*)::int as count from transactions`)).toEqual([{ count: 0 }]);
});

test('a rented one charges nothing, nor does one in a warehouse', async () => {
  const { body: rented } = await create({ ownership: 'rented' });
  const { body: stored } = await create({ project_id: null });
  expect([(await work(rented.id)).status, (await work(stored.id)).status]).toEqual([201, 201]);
  expect(await run(sql`select hours::float8 as hours, cost_cents::int as cents from equipment_events where type = 'usage' order by cost_cents`)).toEqual([{ hours: 8, cents: 0 }, { hours: 8, cents: 2_000_00 }]);
  expect(await charged()).toEqual([]);
});

test('the meter never goes back', async () => {
  const { body: { id } } = await create();
  expect((await work(id, { meter_start: '2499.99' })).body.error.fields).toEqual({ meter_start: 'El contador ya marcaba 2,500 h.' });
  expect((await work(id, { meter_value: '2500' })).body.error.fields).toEqual({ meter_value: 'Debe marcar más que al empezar.' });
  const both = await Promise.all([work(id), work(id, { meter_value: '2509' })]);
  expect(both.map(({ status }) => status).sort()).toEqual([201, 422]);
  expect(await charged()).toHaveLength(1);
});

test('the same use twice is charged once, and with other data it is refused', async () => {
  const { body: machine } = await create();
  const id = randomUUID();
  expect((await Promise.all([work(machine.id, { id }), work(machine.id, { id })])).map(({ status }) => status).sort()).toEqual([200, 201]);
  expect((await work(machine.id, { id, meter_value: '2510' })).body.error.code).toBe('IDEMPOTENCY_CONFLICT');
  expect(await charged()).toHaveLength(1);
});

test('one that counts hours does not accept others', async () => {
  const { body: { id } } = await create();
  expect((await work(id, { hours: '3' })).body.error.fields).toEqual({ hours: 'No coincide con lo que avanzó el contador.' });
});

test('one that measures kilometers says its hours', async () => {
  const { body: { id } } = await create({ meter_unit: 'km', meter_value: '40000' });
  const trip = { meter_start: '40000', meter_value: '40120' };
  expect((await work(id, trip)).body.error.fields).toEqual({ hours: 'Escribe cuántas horas trabajó.' });
  expect((await work(id, { ...trip, hours: '2.5' })).body.meter_value).toBe('40120');
  expect(await charged()).toMatchObject([{ cents: 625_00 }]);
});

test('it is charged where it worked, on a day and in a line that exist', async () => {
  const { body: { id } } = await create();
  const other = await add('budget_categories', { project_id: company.project, name: 'Excavación' });
  expect((await work(id, { occurred_on: '2099-01-01' })).body.error.fields).toEqual({ occurred_on: 'La fecha no puede ser futura.' });
  expect((await work(id, { project_id: null, budget_category_id: other })).body.error.fields).toEqual({ budget_category_id: 'Elige una partida de esta obra.' });
  await run(sql`update projects set status = 'completed', status_changed_at = '2026-01-20T18:00:00Z' where id = ${company.project}`);
  expect((await work(id)).body.error.code).toBe('INVALID_TRANSITION');
  expect((await work(id, { occurred_on: '2026-01-20' })).status).toBe(201);
});

test('the admin, the manager and the resident register it, each one where they are', async () => {
  const { body: mine } = await create();
  const { body: other } = await create({ project_id: null });
  for (const [role, meter_start, meter_value] of [['manager', '2500', '2504'], ['resident', '2504', '2508']] as const) {
    await as(role);
    expect([(await work(mine.id, { meter_start, meter_value })).status, (await work(other.id)).status, (await work(mine.id, { project_id: randomUUID() })).status], role).toEqual([201, 404, 404]);
  }
  await as('accountant');
  expect((await work(mine.id)).status).toBe(403);
});

const fill = async (id: string, more = {}) => read(await EVENT(new Request('https://app.test/', { method: 'POST', body: JSON.stringify({ id: randomUUID(), type: 'fuel', liters: '200', total_cents: 5_600_00, payment_method: 'cash', occurred_on: '2026-01-26', ...more }) }), context(id)));
const spending = () => run(sql`select folio, description, category, project_id, total_cents::int as total, status, source_type from transactions order by created_at`);

test('a load of fuel is one expense of the project, once', async () => {
  const { body: machine } = await create();
  const id = randomUUID();
  expect((await Promise.all([fill(machine.id, { id }), fill(machine.id, { id })])).map(({ status }) => status).sort()).toEqual([200, 201]);
  for (const other of [{ total_cents: 5_700_00 }, { payment_method: 'transfer' }]) expect((await fill(machine.id, { id, ...other })).body.error.code).toBe('IDEMPOTENCY_CONFLICT');
  expect(await spending()).toEqual([{ folio: expect.any(String), description: 'Combustible de Retroexcavadora CAT 320: 200 L', category: 'tools', project_id: company.project, total: 5_600_00, status: 'approved', source_type: 'equipment_event' }]);
  expect(await charged()).toEqual([{ project_id: company.project, budget_category_id: null, category: 'tools', cents: 5_600_00, source_type: 'transaction' }]);
});

test('its work, its operator and its fuel are charged once each', async () => {
  const { body: { id } } = await create();
  await work(id);
  await fill(id, { meter_value: '2508' });
  expect((await charged()).map(({ cents }) => cents)).toEqual([2_000_00, 5_600_00]);
});

test('fuel over the limit waits for approval, and its data are checked', async () => {
  const { body: { id } } = await create();
  await run(sql`update organizations set auto_approve_limit_cents = 200000, manager_approve_limit_cents = 500000 where id = ${company.id}`);
  await as('resident');
  expect((await fill(id, { liters: '0', total_cents: 0 })).body.error.fields).toMatchObject({ liters: 'Escribe cuántos litros.', total_cents: expect.any(String) });
  expect((await fill(id, { meter_value: '2499' })).body.error.fields).toEqual({ meter_value: 'El contador ya marcaba 2,500 h.' });
  expect((await fill(id, { occurred_on: '2099-01-01' })).body.error.fields).toEqual({ occurred_on: 'La fecha no puede ser futura.' });
  expect((await fill(id)).status).toBe(201);
  expect(await spending()).toMatchObject([{ status: 'pending' }]);
  expect(await charged()).toEqual([]);
  await as('accountant');
  expect((await fill(id)).status).toBe(403);
  // It is over the limit of a manager too.
  await as('manager');
  expect((await fill(id)).status).toBe(201);
  expect(await spending()).toMatchObject([{ status: 'pending' }, { status: 'pending' }]);
});
