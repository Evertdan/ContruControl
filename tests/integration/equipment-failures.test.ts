import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { POST as EVENT } from '@/app/api/equipment/[id]/events/route';
import { POST as RESOLVE } from '@/app/api/equipment/[id]/failures/[event_id]/resolve/route';
import { POST as CREATE } from '@/app/api/equipment/route';
import { cancelMovement } from '@/core/finance/application/cancel-movement';
import { watchAll } from '@/core/notifications/application/watch';
import { getAuthContext } from '@/core/access/application/get-auth-context';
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
const leak = { type: 'failure', failure_type: 'hydraulic', severity: 'critical', description: 'Fuga en el sistema hidráulico', occurred_on: '2026-01-26' };
const report = async (id: string, more = {}) => read(await EVENT(new Request('https://app.test/', { method: 'POST', body: JSON.stringify({ id: randomUUID(), ...leak, ...more }) }), context(id)));
const resolve = async (id: string, event_id: string, more = {}) => read(await RESOLVE(new Request('https://app.test/', { method: 'POST', body: JSON.stringify({ resolution: 'Cambio de manguera', ...more }) }), { params: Promise.resolve({ id, event_id }) }));
const paid = { total_cents: 1_160_00, has_invoice: true, payment_method: 'cash', occurred_on: '2026-01-27' };
const spending = () => run(sql`select status, required_approver, category, project_id, total_cents::int as total, tax_cents::int as tax, source_type from transactions`);

test('a minor failure does not stop the equipment, and a critical one does', async () => {
  const { body: { id } } = await create();
  await as('resident');
  expect((await report(id, { severity: 'minor', description: 'Foco fundido' })).body.status).toBe('active');
  expect((await report(id, { severity: 'medium', description: 'Pierde fuerza' })).body.status).toBe('active');
  const { status, body } = await report(id);
  expect(status).toBe(201);
  expect(body.status).toBe('failure');
  expect(body.failures.map(({ severity, description }: Record<string, string>) => [severity, description])).toEqual([['critical', 'Fuga en el sistema hidráulico'], ['medium', 'Pierde fuerza'], ['minor', 'Foco fundido']]);
  expect(await run(sql`select summary, project_id from audit_log where entity_type = 'equipment' order by created_at desc limit 1`)).toEqual([{ summary: 'Reportó una falla que detiene Retroexcavadora CAT 320: Fuga en el sistema hidráulico', project_id: company.project }]);
});

test('the same report twice is one failure, and each field is checked', async () => {
  const { body: machine } = await create();
  const id = randomUUID();
  expect((await Promise.all([report(machine.id, { id }), report(machine.id, { id })])).map(({ status }) => status).sort()).toEqual([200, 201]);
  expect((await report(machine.id, { id, severity: 'minor' })).body.error.code).toBe('IDEMPOTENCY_CONFLICT');
  expect((await report(machine.id, { severity: undefined, description: 'x' })).body.error.fields).toEqual({ severity: 'Indica si puede seguir trabajando.', description: 'Escribe qué pasa, en al menos 3 letras.' });
  expect((await report(machine.id, { occurred_on: '2099-01-01' })).body.error.fields).toEqual({ occurred_on: 'La fecha no puede ser futura.' });
});

test('it works again when no critical failure is left', async () => {
  const { body: { id } } = await create();
  const [first, second, minor] = [randomUUID(), randomUUID(), randomUUID()];
  for (const [event, severity] of [[first, 'critical'], [second, 'critical'], [minor, 'minor']]) await report(id, { id: event, severity });
  expect((await resolve(id, first, { resolution: ' ' })).body.error.fields).toEqual({ resolution: 'Escribe qué se reparó, en al menos 3 letras.' });
  expect((await resolve(id, first)).body).toMatchObject({ status: 'failure', expense: null });
  expect((await resolve(id, second, { meter_value: '2499' })).body.error.fields).toEqual({ meter_value: 'El contador ya marcaba 2,500 h.' });
  expect((await resolve(id, second, { meter_value: '2510' })).body).toMatchObject({ status: 'active', meter_value: '2510', next_maintenance_meter: '3000', failures: [{ id: minor }] });
  expect((await resolve(id, second, { meter_value: '2510' })).status).toBe(200);
  for (const other of [{ meter_value: '2510', resolution: 'Otra cosa' }, { meter_value: '2511' }, {}]) expect((await resolve(id, second, other)).body.error.code).toBe('INVALID_TRANSITION');
  expect(await spending()).toEqual([]);
});

test('a failure of equipment that already was stopped for another reason leaves it as it is', async () => {
  const { body: { id } } = await create();
  await run(sql`update equipment set status = 'maintenance' where id = ${id}`);
  const event = randomUUID();
  expect((await report(id, { id: event })).body.status).toBe('maintenance');
  expect((await resolve(id, event)).body.status).toBe('maintenance');
});

test('a repair with a cost creates one expense, within the limits of approval', async () => {
  const { body: { id } } = await create();
  const event = randomUUID();
  await report(id, { id: event });
  expect((await resolve(id, event, { ...paid, payment_method: undefined })).body.error.fields).toEqual({ payment_method: 'Elige la forma de pago.' });
  const answers = await Promise.all([resolve(id, event, paid), resolve(id, event, paid)]);
  for (const other of [{ payment_method: 'transfer' }, { has_invoice: false }, { occurred_on: '2026-01-26' }, { project_id: null }]) expect((await resolve(id, event, { ...paid, ...other })).body.error.code).toBe('INVALID_TRANSITION');
  expect(answers.map(({ status }) => status)).toEqual([200, 200]);
  expect(await spending()).toEqual([{ status: 'approved', required_approver: null, category: 'tools', project_id: company.project, total: 1_160_00, tax: 160_00, source_type: 'equipment_event' }]);
  expect(await run(sql`select amount_cents::int as cents from cost_entries`)).toEqual([{ cents: 1_000_00 }]);
  const other = randomUUID();
  await report(id, { id: other });
  await run(sql`update organizations set auto_approve_limit_cents = 200000, manager_approve_limit_cents = 500000 where id = ${company.id}`);
  await as('manager');
  expect((await resolve(id, other, { ...paid, total_cents: 6_000_00 })).body).toMatchObject({ status: 'active', expense: { status: 'pending' } });
  expect((await spending()).filter(({ status }) => status === 'pending')).toMatchObject([{ required_approver: 'admin', total: 6_000_00 }]);
});

test('repairs of the same day add up for the limit, and the expense can be cancelled', async () => {
  const { body: { id } } = await create();
  await run(sql`update organizations set auto_approve_limit_cents = 200000, manager_approve_limit_cents = 500000 where id = ${company.id}`);
  const manager = await as('manager');
  await as('admin');
  const events = [randomUUID(), randomUUID()];
  for (const event of events) await report(id, { id: event });
  vi.mocked(currentIdentity).mockResolvedValue(manager);
  const first = (await resolve(id, events[0]!, paid)).body.expense;
  expect(first.status).toBe('approved');
  expect((await resolve(id, events[1]!, paid)).body.expense.status).toBe('pending');
  const { version } = (await run(sql`select version from transactions where id = ${first.id}`))[0] as { version: number };
  await cancelMovement(await getAuthContext(await signIn(company, 'admin')), first.id, { version, reason: 'Se registró por error' }, db);
  expect(await run(sql`select coalesce(sum(amount_cents), 0)::int as cents from cost_entries`)).toEqual([{ cents: 0 }]);
});

test('without a project the expense is of the company, and only who runs it registers it', async () => {
  const { body: { id } } = await create({ project_id: null });
  const event = randomUUID();
  await report(id, { id: event });
  expect((await resolve(id, event, paid)).body.expense.status).toBe('approved');
  expect(await spending()).toMatchObject([{ project_id: null }]);
});

test('each role does its part, only in what it reaches', async () => {
  const { body: { id } } = await create();
  const { body: other } = await create({ project_id: null });
  const event = randomUUID();
  await as('resident');
  await report(id, { id: event });
  expect([(await report(other.id)).status, (await resolve(id, event)).status]).toEqual([404, 403]);
  await as('manager');
  expect([(await report(id)).status, (await report(other.id)).status, (await resolve(other.id, event)).status, (await resolve(id, event)).status]).toEqual([201, 404, 404, 200]);
  await as('accountant');
  expect((await report(id)).status).toBe(403);
});

test('a critical failure tells the admin and the manager, until it is repaired', async () => {
  const [admin, manager, resident] = [await as('admin'), await as('manager'), await as('resident')];
  await as('admin');
  const { body: { id } } = await create();
  const event = randomUUID();
  await report(id, { id: event });
  await report(id, { severity: 'minor', description: 'Foco fundido' });
  const told = () => run(sql`select user_id, severity, title, body, resolved_at is not null as ended from notifications where type = 'equipment' and user_id in (${admin.userId}, ${manager.userId}, ${resident.userId}) order by user_id`);
  await watchAll(db, [company.id]);
  const one = { severity: 'critical', title: 'Equipo con falla', body: 'Retroexcavadora CAT 320 · Fuga en el sistema hidráulico · Casa de prueba' };
  expect(await told()).toEqual([admin.userId, manager.userId].sort().map((user_id) => ({ user_id, ...one, ended: false })));
  await resolve(id, event);
  await watchAll(db, [company.id]);
  expect((await told()).every(({ ended }) => ended)).toBe(true);
});

test('the service is announced by hours or by kilometers, and never before', async () => {
  const [admin, manager, resident] = [await as('admin'), await as('manager'), await as('resident')];
  await as('admin');
  const { body: digger } = await create({ meter_value: '2500' });
  const { body: truck } = await create({ name: 'Camioneta', kind: 'vehicle', meter_unit: 'km', meter_value: '40000', maintenance_interval: '8500', project_id: null });
  await run(sql`update equipment set meter_value = case id when ${digger.id} then 2999.99 else 48500 end`);
  const told = () => run(sql`select user_id, severity, title, body, resolved_at is not null as ended from notifications where type = 'equipment' and user_id in (${admin.userId}, ${manager.userId}, ${resident.userId}) order by body, user_id`);
  await watchAll(db, [company.id]);
  const one = { severity: 'info', title: 'Mantenimiento pendiente', ended: false };
  const both = (body: string) => [admin.userId, manager.userId].sort().map((user_id) => ({ ...one, user_id, body }));
  const ofTruck = both('Camioneta · marca 48500 km y le toca a 48500');
  expect(await told()).toEqual(ofTruck);
  await run(sql`update equipment set meter_value = 3000 where id = ${digger.id}`);
  await watchAll(db, [company.id]);
  await watchAll(db, [company.id]);
  const body = 'Retroexcavadora CAT 320 · marca 3000 horas y le toca a 3000 · Casa de prueba';
  expect(await told()).toEqual([...ofTruck, ...both(body)]);
  await run(sql`update equipment set status = 'maintenance' where id = any(${sql.param([digger.id, truck.id])}::uuid[])`);
  await watchAll(db, [company.id]);
  expect((await told()).map(({ ended }) => ended)).toEqual([true, true, true, true]);
});

test('a stopped project refuses the cost of a repair and names the field, unlike one that is already repaired', async () => {
  const { body: { id } } = await create();
  const event = randomUUID();
  await report(id, { id: event });
  await run(sql`update projects set status = 'suspended', status_changed_at = '2026-01-21T18:00:00Z', status_reason = 'Lluvia' where id = ${company.project}`);
  expect((await resolve(id, event, paid)).body.error).toMatchObject({ code: 'INVALID_TRANSITION', fields: { project_id: 'Elige otra obra.' } });
  expect((await resolve(id, event)).status).toBe(200);
  expect((await resolve(id, event, paid)).body.error.fields).toBeUndefined();
});
