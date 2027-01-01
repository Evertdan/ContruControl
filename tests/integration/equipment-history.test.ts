import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { POST as RESOLVE } from '@/app/api/equipment/[id]/failures/[event_id]/resolve/route';
import { GET as HISTORY, POST as EVENT } from '@/app/api/equipment/[id]/events/route';
import { POST as CREATE } from '@/app/api/equipment/route';
import { getAuthContext } from '@/core/access/application/get-auth-context';
import { cancelMovement } from '@/core/finance/application/cancel-movement';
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
const send = async (route: typeof EVENT, id: string, body: object) => read(await route(new Request('https://app.test/', { method: 'POST', body: JSON.stringify(body) }), context(id)));
const leak = (id: string) => send(EVENT, id, { id: randomUUID(), type: 'failure', failure_type: 'hydraulic', severity: 'critical', description: 'Fuga de aceite', occurred_on: '2026-01-26' });
const serve = (id: string, more = {}) => send(EVENT, id, { id: randomUUID(), type: 'maintenance', service_type: 'preventive', description: 'Cambio de aceite y filtros', meter_value: '3010', occurred_on: '2026-01-26', ...more });
const paid = { total_cents: 3_500_00, has_invoice: true, payment_method: 'transfer' };

const work = { type: 'usage', meter_start: '2500', meter_value: '2508', occurred_on: '2026-01-20' };
const fuel = { type: 'fuel', liters: '200', total_cents: 5_600_00, payment_method: 'cash', occurred_on: '2026-01-21' };
const history = async (id: string, query = '') => read(await HISTORY(new Request(`https://app.test/?${query}`), context(id)));
const register = (id: string, body: object) => send(EVENT, id, { id: randomUUID(), ...body });
/** All that can happen to a machine, once. */
async function busy() {
  const { body: { id } } = await create();
  await register(id, work);
  await register(id, fuel);
  await leak(id);
  await serve(id, { ...paid, occurred_on: '2026-01-27' });
  return id as string;
}

test('its record has its work, fuel, failures, services and places', async () => {
  const id = await busy();
  const { body } = await history(id);
  expect(body.data.map(({ type, cost_cents }: Record<string, unknown>) => [type, cost_cents])).toEqual([['assignment', 0], ['maintenance', 3_500_00], ['failure', 0], ['fuel', 5_600_00], ['usage', 2_000_00]]);
  expect(body.data[1]).toMatchObject({ occurred_on: '2026-01-27', project: 'Casa de prueba', description: 'Cambio de aceite y filtros', service_type: 'preventive', meter_value: '3010', expense: { status: 'approved' } });
  expect(body.data[4]).toMatchObject({ hours: '8', meter_value: '2508', expense: null, photo_count: 0 });
  expect((await history(id, 'type=fuel')).body.data).toMatchObject([{ type: 'fuel', liters: '200' }]);
  expect((await history(id, 'type=other')).status).toBe(422);
  const first = (await history(id, 'limit=2')).body;
  const rest = (await history(id, `limit=10&cursor=${first.next_cursor}`)).body;
  expect([...first.data, ...rest.data]).toEqual(body.data);
});

test('a cancelled expense no longer counts, nor does what is of another month', async () => {
  const { body: { id } } = await create();
  const today = (await run(sql`select (now() at time zone timezone)::date::text as day from organizations where id = ${company.id}`))[0]!.day as string;
  await register(id, { ...fuel, occurred_on: today });
  await register(id, fuel);
  expect((await history(id)).body.spent_this_month_cents).toBe(today.startsWith('2026-01') ? 11_200_00 : 5_600_00);
  const expense = (await run(sql`select id, version from transactions where occurred_on = ${today} order by created_at limit 1`))[0] as { id: string; version: number };
  await cancelMovement(await getAuthContext(await signIn(company, 'admin')), expense.id, { version: expense.version, reason: 'Se registró por error' }, db);
  const { body } = await history(id, 'type=fuel');
  expect(body.data.map(({ cost_cents }: { cost_cents: number }) => cost_cents).sort()).toEqual([0, 5_600_00]);
  expect(body.spent_this_month_cents).toBe(today.startsWith('2026-01') ? 5_600_00 : 0);
});

test('a repair counts in the month it was paid, not in the one of the failure', async () => {
  const { body: { id } } = await create();
  const event = randomUUID();
  await send(EVENT, id, { id: event, type: 'failure', failure_type: 'hydraulic', severity: 'critical', description: 'Fuga de aceite', occurred_on: '2025-12-30' });
  const today = (await run(sql`select (now() at time zone timezone)::date::text as day from organizations where id = ${company.id}`))[0]!.day;
  const { total_cents, payment_method, has_invoice } = paid;
  expect((await RESOLVE(new Request('https://app.test/', { method: 'POST', body: JSON.stringify({ resolution: 'Cambio de manguera', total_cents, payment_method, has_invoice, occurred_on: today }) }), { params: Promise.resolve({ id, event_id: event }) })).status).toBe(200);
  expect((await history(id)).body.spent_this_month_cents).toBe(total_cents);
});

test('each role sees the history of what it reaches, and only who sees costs knows them', async () => {
  const id = await busy();
  const { body: other } = await create({ project_id: null });
  await as('resident');
  const { body } = await history(id);
  expect([body.data.length, JSON.stringify(body).includes('cents'), JSON.stringify(body).includes('folio')]).toEqual([5, false, false]);
  expect((await history(other.id)).status).toBe(404);
  await run(sql`update equipment_events set project_id = null where type = 'fuel'`);
  expect((await history(id, 'type=fuel')).body.data).toMatchObject([{ project: null }]);
  await as('accountant');
  expect((await history(id)).body.data[1].cost_cents).toBe(3_500_00);
});

test('a place that someone does not reach is said without its name', async () => {
  const hidden = randomUUID();
  await run(sql`insert into projects (id, organization_id, created_by, client_id, name, location, contract_cents, tax_rate, start_date, execution_days) select ${hidden}, organization_id, 'user', client_id, 'Obra reservada', location, contract_cents, tax_rate, start_date, execution_days from projects where id = ${company.project}`);
  const { body: { id } } = await create({ project_id: hidden });
  expect((await register(id, { type: 'assignment', version: 1, project_id: company.project, occurred_on: '2026-01-26' })).status).toBeLessThan(300);
  await as('resident');
  const { body } = await history(id);
  expect(body.data.map(({ project, is_elsewhere }: Record<string, unknown>) => `${project} ${is_elsewhere}`).sort()).toEqual(['Casa de prueba false', 'null true']);
  expect([JSON.stringify(body).includes('Obra reservada'), JSON.stringify(body).includes(hidden)]).toEqual([false, false]);
});

test('a place is marked when one from an earlier day was said after it, and only then', async () => {
  const { body: machine } = await create();
  await run(sql`update equipment_events set occurred_on = '2026-01-20'`);
  const move = async (version: number, project_id: string | null, occurred_on: string) => (await register(machine.id, { type: 'assignment', version, project_id, occurred_on })).body;
  const marked = async () => (await history(machine.id)).body.data.map((one: Record<string, unknown>) => [one.occurred_on, one.is_superseded ?? false]);
  const moved = await move(machine.version, null, '2026-01-24');
  expect(await marked()).toEqual([['2026-01-24', false], ['2026-01-20', false]]);
  const other = randomUUID();
  await run(sql`insert into projects (id, organization_id, created_by, client_id, name, location, contract_cents, tax_rate, start_date, execution_days) select ${other}, organization_id, 'user', client_id, 'Otra', location, contract_cents, tax_rate, start_date, execution_days from projects where id = ${company.project}`);
  await move(moved.version, other, '2026-01-22');
  expect(await marked()).toEqual([['2026-01-24', true], ['2026-01-22', false], ['2026-01-20', false]]);
});
