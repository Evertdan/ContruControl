import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { POST as EVENT } from '@/app/api/equipment/[id]/events/route';
import { POST as STATUS } from '@/app/api/equipment/[id]/status/route';
import { POST as CREATE } from '@/app/api/equipment/route';
import type { Role } from '@/core/shared/permissions';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { placesOn } from '@/db/equipment-events';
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
const assign = (id: string, more = {}) => send(EVENT, id, { id: randomUUID(), type: 'assignment', version: 1, project_id: null, occurred_on: '2026-01-26', ...more });
const put = (id: string, version: number, status: string, reason = 'Cambio de temporada') => send(STATUS, id, { version, status, reason });
const leak = (id: string) => send(EVENT, id, { id: randomUUID(), type: 'failure', failure_type: 'hydraulic', severity: 'critical', description: 'Fuga de aceite', occurred_on: '2026-01-26' });
async function another(name: string, status = 'active') {
  const id = randomUUID();
  await run(sql`insert into projects (id, organization_id, created_by, client_id, name, location, status, contract_cents, tax_rate, start_date, execution_days) select ${id}, organization_id, 'user', client_id, ${name}, location, ${status}, contract_cents, tax_rate, start_date, execution_days from projects where id = ${company.project}`);
  return id;
}

test('a machine that goes to another project leaves the one where it was', async () => {
  const { body: { id } } = await create();
  const project = await another('Remodelación López');
  await as('manager');
  const { status, body } = await assign(id, { project_id: project, until_on: '2026-02-15' });
  expect(status).toBe(201);
  expect(body).toMatchObject({ project_id: project, project: 'Remodelación López', meter_value: '2500' });
  expect(await run(sql`select project_id, occurred_on::text as day, until_on::text as until from equipment_events where type = 'assignment' and until_on is not null`)).toEqual([{ project_id: project, day: '2026-01-26', until: '2026-02-15' }]);
  // Both projects know it: the one that it leaves and the one where it arrives.
  expect((await run(sql`select project_id from change_log where entity_type = 'equipment' order by seq desc limit 2`)).map(({ project_id }) => project_id).sort()).toEqual([company.project, project].sort());
  expect((await assign(id, { version: body.version })).body).toMatchObject({ project_id: null, project: null });
});

test('one assigned from a day before its last move is there since that day', async () => {
  const { body: machine } = await create();
  await run(sql`update equipment_events set occurred_on = '2026-01-20'`);
  const [first, second] = [await another('Casa García'), await another('Remodelación López')];
  const { body: moved } = await assign(machine.id, { project_id: first, occurred_on: '2026-01-24' });
  await assign(machine.id, { project_id: second, occurred_on: '2026-01-22', version: moved.version });
  const on = async (day: string) => company.run((tx) => placesOn(tx, machine.id, day));
  // What was said last counts: it was never in the first one, and before that day nothing changes.
  expect([await on('2026-01-21'), await on('2026-01-22'), await on('2026-01-24'), await on('2026-01-26')]).toEqual([[company.project], [second, company.project], [second], [second]]);
});

test('two people that assign it at once do not put it in two projects', async () => {
  const { body: machine } = await create({ project_id: null });
  const [first, second] = [await another('Casa García'), await another('Remodelación López')];
  const answers = await Promise.all([assign(machine.id, { project_id: first }), assign(machine.id, { project_id: second })]);
  expect(answers.map(({ status }) => status).sort()).toEqual([201, 409]);
  expect(answers.find(({ status }) => status === 409)!.body.error.code).toBe('VERSION_CONFLICT');
  const id = randomUUID();
  const same = { id, version: machine.version + 1, project_id: company.project };
  expect([(await assign(machine.id, same)).status, (await assign(machine.id, same)).status]).toEqual([201, 200]);
  expect((await assign(machine.id, { ...same, project_id: first })).body.error.code).toBe('IDEMPOTENCY_CONFLICT');
});

test('an assignment needs another place that is open, and dates that make sense', async () => {
  const { body: { id } } = await create();
  const stopped = await another('Casa detenida', 'completed');
  expect((await assign(id, { project_id: company.project })).body.error.fields).toEqual({ project_id: 'Ya está ahí. Elige otra obra.' });
  expect((await assign(id, { project_id: stopped })).body.error.code).toBe('INVALID_TRANSITION');
  expect((await assign(id, { project_id: randomUUID() })).status).toBe(404);
  expect((await assign(id, { occurred_on: '2099-01-01' })).body.error.fields).toEqual({ occurred_on: 'Asígnalo el día en que llega.' });
  expect((await assign(id, { until_on: '2026-01-25' })).body.error.fields).toEqual({ until_on: 'No puede terminar antes de empezar.' });
});

test('its state follows the steps of the guide, with a reason', async () => {
  const { body: { id, version } } = await create();
  expect((await put(id, version, 'maintenance', ' ')).body.error.fields).toEqual({ reason: 'Escribe el motivo, en al menos 3 letras.' });
  const { body: stopped } = await put(id, version, 'maintenance', 'Servicio de las 3,000 horas');
  expect(stopped.status).toBe('maintenance');
  expect(await run(sql`select summary, changes from audit_log where entity_type = 'equipment' order by created_at desc limit 1`)).toMatchObject([{ summary: 'Puso Retroexcavadora CAT 320 en mantenimiento: Servicio de las 3,000 horas' }]);
  expect((await put(id, stopped.version, 'in_transit')).body.error).toMatchObject({ code: 'INVALID_TRANSITION', message: 'Un equipo en mantenimiento no puede pasar a en tránsito.' });
  expect((await put(id, version, 'active')).body.error.code).toBe('VERSION_CONFLICT');
  let last = stopped;
  for (const status of ['inactive', 'in_transit', 'active']) { last = (await put(id, last.version, status)).body; expect(last.status).toBe(status); }
});

test('a failure is reported and repaired, not typed as a state', async () => {
  const { body: { id, version } } = await create();
  expect((await put(id, version, 'failure')).body.error.message).toBe('Reporta la falla para detener el equipo.');
  const { body: broken } = await leak(id);
  expect((await put(id, broken.version, 'active')).body.error.message).toBe('Tiene una falla crítica abierta. Márcala como reparada.');
  expect((await put(id, broken.version, 'maintenance')).body.status).toBe('maintenance');
});

test('only the office assigns it and changes its state', async () => {
  const { body: { id, version } } = await create();
  for (const role of ['resident', 'accountant'] as const) {
    await as(role);
    expect([(await assign(id)).status, (await put(id, version, 'inactive')).status]).toEqual([403, 403]);
  }
});
