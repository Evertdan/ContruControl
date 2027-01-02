import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { POST as EVENT } from '@/app/api/equipment/[id]/events/route';
import { POST as STATUS } from '@/app/api/equipment/[id]/status/route';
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
const send = async (route: typeof EVENT, id: string, body: object) => read(await route(new Request('https://app.test/', { method: 'POST', body: JSON.stringify(body) }), context(id)));
const put = (id: string, version: number, status: string, reason = 'Cambio de temporada') => send(STATUS, id, { version, status, reason });
const leak = (id: string) => send(EVENT, id, { id: randomUUID(), type: 'failure', failure_type: 'hydraulic', severity: 'critical', description: 'Fuga de aceite', occurred_on: '2026-01-26' });
const serve = (id: string, more = {}) => send(EVENT, id, { id: randomUUID(), type: 'maintenance', service_type: 'preventive', description: 'Cambio de aceite y filtros', meter_value: '3010', occurred_on: '2026-01-26', ...more });
const paid = { total_cents: 3_500_00, has_invoice: true, payment_method: 'transfer' };
const spending = () => run(sql`select description, category, project_id, total_cents::int as total, status from transactions`);

test('a service saves its cost and its meter, and the next one is counted from there', async () => {
  const { body: { id, version } } = await create();
  await put(id, version, 'maintenance');
  await as('manager');
  const { status, body } = await serve(id, paid);
  expect(status).toBe(201);
  expect(body).toMatchObject({ status: 'active', meter_value: '3010', next_maintenance_meter: '3510', expense: { status: 'pending' } }); // over the limit of who captures
  expect(await spending()).toEqual([{ description: 'Servicio de Retroexcavadora CAT 320: Cambio de aceite y filtros', category: 'tools', project_id: company.project, total: 3_500_00, status: 'pending' }]);
  expect((await run(sql`select id from transactions`))[0]!.id).toBe(body.expense.id);
});

test('the cost of a past service is of the project where it was that day', async () => {
  const { body: machine } = await create();
  await run(sql`update equipment_events set occurred_on = '2026-01-10'`);
  const { body: moved } = await send(EVENT, machine.id, { id: randomUUID(), type: 'assignment', version: machine.version, project_id: null, occurred_on: '2026-01-20' });
  expect(moved.project_id).toBeNull();
  await serve(machine.id, { ...paid, occurred_on: '2026-01-15' });
  await serve(machine.id, { ...paid, occurred_on: '2026-01-25' });
  // Whoever registers it can still say another one.
  await serve(machine.id, { ...paid, occurred_on: '2026-01-25', project_id: company.project });
  expect(await run(sql`select occurred_on::text as day, project_id from transactions order by created_at`)).toEqual([{ day: '2026-01-15', project_id: company.project }, { day: '2026-01-25', project_id: null }, { day: '2026-01-25', project_id: company.project }]);
});

test('the next service can be another, and it stays as the interval', async () => {
  const { body: { id } } = await create();
  expect((await serve(id, { next_meter: '3010' })).body.error.fields).toEqual({ next_meter: 'Debe ser después de lo que marca hoy.' });
  expect((await serve(id, { next_meter: '3260' })).body).toMatchObject({ next_maintenance_meter: '3260', maintenance_interval: '250', expense: null });
  expect(await spending()).toEqual([]);
});

test('the same service twice is one, with one expense', async () => {
  const { body: machine } = await create();
  const id = randomUUID();
  const answers = await Promise.all([serve(machine.id, { id, ...paid }), serve(machine.id, { id, ...paid })]);
  expect(answers.map(({ status }) => status).sort()).toEqual([200, 201]);
  expect(answers[0]!.body.expense).toEqual(answers[1]!.body.expense);
  for (const other of [{ total_cents: 1 }, { payment_method: 'cash' }, { next_meter: '3300' }]) expect((await serve(machine.id, { id, ...paid, ...other })).body.error.code).toBe('IDEMPOTENCY_CONFLICT');
  expect(await spending()).toHaveLength(1);
});

test('its data are checked, and a critical failure is not repaired by a service', async () => {
  const { body: { id, version } } = await create();
  expect((await serve(id, { service_type: undefined, description: 'x' })).body.error.fields).toEqual({ service_type: 'Elige si fue preventivo o una reparación.', description: 'Escribe qué se hizo, en al menos 3 letras.' });
  expect((await serve(id, { meter_value: '2499' })).body.error.fields).toEqual({ meter_value: 'El contador ya marcaba 2,500 h.' });
  expect((await serve(id, { occurred_on: '2099-01-01' })).body.error.fields).toEqual({ occurred_on: 'La fecha no puede ser futura.' });
  expect((await serve(id, { total_cents: 1 })).body.error.fields).toEqual({ payment_method: 'Elige la forma de pago.' });
  await put(id, version, 'maintenance');
  await leak(id);
  expect((await serve(id)).body).toMatchObject({ status: 'maintenance', failures: [{ severity: 'critical' }] });
});

test('only the office registers it, within the limits of approval', async () => {
  const { body: { id } } = await create();
  await run(sql`update organizations set auto_approve_limit_cents = 200000, manager_approve_limit_cents = 300000 where id = ${company.id}`);
  for (const role of ['resident', 'accountant'] as const) { await as(role); expect((await serve(id)).status).toBe(403); }
  await as('manager');
  expect((await serve(id, paid)).body.expense.status).toBe('pending');
});

test('a stopped project refuses the cost and names the field, and another project takes it', async () => {
  const { body: { id } } = await create();
  const other = randomUUID();
  await run(sql`insert into projects (id, organization_id, created_by, client_id, name, location, contract_cents, tax_rate, start_date, execution_days) select ${other}, organization_id, 'user', client_id, 'Otra', location, contract_cents, tax_rate, start_date, execution_days from projects where id = ${company.project}`);
  await run(sql`update projects set status = 'suspended', status_changed_at = '2026-01-21T18:00:00Z', status_reason = 'Lluvia' where id = ${company.project}`);
  const { status, body } = await serve(id, paid);
  expect([status, body.error.code, body.error.fields]).toEqual([409, 'INVALID_TRANSITION', { project_id: 'Elige otra obra.' }]);
  expect(await spending()).toEqual([]);
  expect((await serve(id, { ...paid, project_id: other })).status).toBe(201);
  expect(await spending()).toMatchObject([{ project_id: other }]);
});
