import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { POST as VOID } from '@/app/api/equipment/[id]/events/[event_id]/void/route';
import { GET as HISTORY, POST as EVENT } from '@/app/api/equipment/[id]/events/route';
import { POST as RESOLVE } from '@/app/api/equipment/[id]/failures/[event_id]/resolve/route';
import { GET as ONE } from '@/app/api/equipment/[id]/route';
import { POST as CREATE } from '@/app/api/equipment/route';
import { getAuthContext } from '@/core/access/application/get-auth-context';
import { getBudgetReport } from '@/core/finance/application/budget-report';
import type { Role } from '@/core/shared/permissions';
import { push } from '@/core/sync/application/push';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { currentIdentity } from '@/lib/server/session';
import { createCompany, reason, signIn } from './fixtures';

vi.mock('@/lib/server/session', () => ({ currentIdentity: vi.fn(async () => null) }));

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
let [company, digger] = [] as unknown as [Awaited<ReturnType<typeof createCompany>>, string];
beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  vi.stubEnv('DATABASE_URL', url);
});
beforeEach(async () => {
  company = await createCompany(db);
  await as('admin');
  digger = await create();
});
afterAll(() => db.$client.end());

const as = async (role: Role) => { const session = await signIn(company, role, [company.project]); vi.mocked(currentIdentity).mockResolvedValue(session); return session; };
const run = async (query: ReturnType<typeof sql>) => (await company.run((tx) => tx.execute(query))).rows;
const read = async (answer: Response) => ({ status: answer.status, body: await answer.json() });
const post = (body: object) => new Request('https://app.test/', { method: 'POST', body: JSON.stringify(body) });
const at = (id: string, event_id = '') => ({ params: Promise.resolve({ id, event_id }) });
const create = async (more = {}) => (await read(await CREATE(post({
  id: randomUUID(), name: 'Retroexcavadora', ownership: 'owned', meter_unit: 'hours', meter_value: '2500', monthly_cost_cents: 40_000_00, monthly_hours: '160', maintenance_interval: '500', fuel_liters_per_hour: '7', fuel_price_cents: 25_00,
  operator_employee_id: null, project_id: company.project, ...more,
})))).body.id as string;
const register = async (more: object, id = digger) => read(await EVENT(post({ id: randomUUID(), occurred_on: '2026-01-26', ...more }), at(id)));
const shift = (more = {}) => ({ id: randomUUID(), type: 'usage', meter_start: '2500', meter_value: '2508', occurred_on: '2026-01-26', ...more });
const use = async (more = {}, id = digger) => { const one = shift(more); expect((await register(one, id)).status).toBe(201); return one.id; };
const cancel = async (event: string, more: object = {}, id = digger) => read(await VOID(post({ reason: 'Se escribió 25080 en vez de 2508', ...more }), at(id, event)));
const meter = async (id = digger) => (await read(await ONE(new Request('https://app.test/'), at(id)))).body.meter_value;
const costs = () => run(sql`select project_id, budget_category_id, category, occurred_on::text as day, amount_cents::int as cents, source_type, source_id from cost_entries order by amount_cents desc, created_at`);
const history = async (id = digger) => (await read(await HISTORY(new Request('https://app.test/?type=usage'), at(id)))).body.data;
const message = async (event: string) => { const { status, body } = await cancel(event); return [status, body.error?.code, body.error?.message]; };

test('voiding the last use gives back its charge, its meter, and leaves it in the history', async () => {
  const line = randomUUID();
  await run(sql`insert into budget_categories (id, organization_id, created_by, project_id, name) values (${line}, ${company.id}, 'user', ${company.project}, 'Excavación')`);
  await use();
  const wrong = await use({ meter_start: '2508', meter_value: '25080', budget_category_id: line });
  // What it costs now does not change what it charged then.
  await run(sql`update equipment set monthly_cost_cents = 1 where id = ${digger}`);
  const { status, body } = await cancel(wrong);
  expect([status, body.meter_value, await meter()]).toEqual([200, '2508', '2508']);
  const entry = { project_id: company.project, budget_category_id: line, category: 'tools', day: '2026-01-26', source_id: wrong };
  const cents = 22_572 * 250_00;
  const all = await costs();
  expect(all).toHaveLength(3);
  expect(all).toEqual(expect.arrayContaining([{ ...entry, cents, source_type: 'equipment_event' }, { ...entry, cents: -cents, source_type: 'reversal' }]));
  expect(await history()).toMatchObject([{ id: wrong, hours: '22572', cost_cents: 0, voided_at: expect.any(String), voider: null, void_reason: 'Se escribió 25080 en vez de 2508', is_last_use: false }, { voided_at: null, void_reason: null, cost_cents: 2_000_00, is_last_use: true }]);
  expect((await run(sql`select summary, project_id from audit_log where summary like 'Anuló%'`))).toEqual([{ summary: 'Anuló 22572 horas de uso de Retroexcavadora. Motivo: Se escribió 25080 en vez de 2508', project_id: company.project }]);
  const { latest } = (await getBudgetReport(await getAuthContext(await as('admin')), company.project, new URLSearchParams({ line }), db)) as unknown as { latest: { description: string | null; amount_cents: number }[] };
  expect(latest.map(({ description, amount_cents }) => [description, amount_cents]).sort()).toEqual([['Uso de equipo anulado', -cents], [null, cents]].sort());
});

test('it happens once, also with two requests at the same time', async () => {
  const id = await use();
  const both = await Promise.all([cancel(id), cancel(id), cancel(id, { reason: 'Otro motivo' })]);
  expect(both.map(({ status }) => status).filter((one) => one !== 200).every((one) => one === 409)).toBe(true);
  expect(both.some(({ status }) => status === 200)).toBe(true);
  expect((await costs()).map(({ cents }) => cents)).toEqual([2_000_00, -2_000_00]);
  expect(await meter()).toBe('2500');
  await as('admin');
  expect(await message(id)).toEqual([409, 'INVALID_TRANSITION', 'Este uso ya está anulado.']);
});

test('only an admin voids one, with a reason, and of this machine', async () => {
  const id = await use();
  for (const role of ['manager', 'resident', 'accountant'] as const) {
    await as(role);
    expect((await cancel(id)).status, role).toBe(403);
  }
  await as('admin');
  for (const text of ['', ' no ', 'x'.repeat(501)]) expect((await cancel(id, { reason: text })).body.error.fields).toEqual({ reason: expect.any(String) });
  const other = await create();
  const fuel = randomUUID();
  await register({ id: fuel, type: 'fuel', liters: '20', total_cents: 500_00, payment_method: 'cash' });
  for (const [event, machine] of [[id, other], [fuel, digger], [randomUUID(), digger], ['x', digger]] as const) expect((await cancel(event, {}, machine)).status).toBe(404);
  expect([await meter(), (await costs()).filter(({ source_type }) => source_type === 'reversal')]).toEqual(['2508', []]);
});

test('a use that charged nothing is voided without a compensation', async () => {
  const rented = await create({ ownership: 'rented' });
  const stored = await create({ project_id: null });
  for (const machine of [rented, stored]) {
    expect((await cancel(await use({}, machine), {}, machine)).status).toBe(200);
    expect(await meter(machine)).toBe('2500');
  }
  expect(await costs()).toEqual([]);
});

test('only the last one is voided, and then the one before', async () => {
  const first = await use();
  const last = await use({ meter_start: '2510', meter_value: '2512' });
  expect(await message(first)).toEqual([409, 'INVALID_TRANSITION', 'Hay un uso más reciente. Anula primero ese.']);
  expect((await cancel(last)).body.meter_value).toBe('2508');
  expect((await cancel(first)).body.meter_value).toBe('2500');
});

const service = { type: 'maintenance', service_type: 'preventive', description: 'Cambio de aceite', total_cents: 0 };
test('what read that meter later keeps the use', async () => {
  const cases: [string, (id: string) => Promise<unknown>][] = [
    ['Después se registró un servicio con ese contador. Este uso ya no se puede anular.', (id) => register({ ...service, meter_value: '2508' }, id)],
    ['Después se cargó combustible con ese contador. Este uso ya no se puede anular.', (id) => register({ type: 'fuel', liters: '20', total_cents: 500_00, payment_method: 'cash', meter_value: '2508' }, id)],
    ['Después se reparó una falla con ese contador. Este uso ya no se puede anular.', async (id) => {
      const failure = randomUUID();
      await register({ id: failure, type: 'failure', failure_type: 'mechanical', severity: 'minor', description: 'Ruido raro' }, id);
      await RESOLVE(post({ resolution: 'Se ajustó', meter_value: '2509' }), at(id, failure));
    }],
    ['Después el equipo cambió de lugar. Este uso ya no se puede anular.', (id) => register({ type: 'assignment', version: 2, project_id: null }, id)],
  ];
  for (const [text, happens] of cases) {
    const machine = await create();
    const id = await use({}, machine);
    await happens(machine);
    expect((await cancel(id, {}, machine)).body.error?.message).toBe(text);
  }
  expect((await costs()).filter(({ source_type }) => source_type === 'reversal')).toEqual([]);
});

test('what did not read the meter does not keep it, and the fuel stays as its own expense', async () => {
  await register({ ...service, meter_value: '2500' });
  const id = await use();
  await register({ type: 'fuel', liters: '20', total_cents: 500_00, payment_method: 'cash' });
  await register({ type: 'failure', failure_type: 'mechanical', severity: 'critical', description: 'Ruido raro' });
  const { body } = await cancel(id);
  expect([body.meter_value, body.status, body.next_maintenance_meter, body.failures.length]).toEqual(['2500', 'failure', '3000', 1]);
  expect((await costs()).map(({ cents }) => cents)).toEqual([2_000_00, 500_00, -2_000_00]);
  expect(await run(sql`select status from transactions`)).toEqual([{ status: 'approved' }]);
});

test('a service that the wrong meter asked for is no longer due', async () => {
  const id = await use({ meter_value: '25080' });
  const isDue = async () => (await run(sql`select meter_value >= last_maintenance_meter + maintenance_interval as is_due from equipment where id = ${digger}`))[0]!.is_due;
  expect(await isDue()).toBe(true);
  await cancel(id);
  expect(await isDue()).toBe(false);
});

test('a closed project keeps its costs, and a stopped one gives them back', async () => {
  const id = await use();
  const become = (status: string) => run(sql`update projects set status = ${status} where id = ${company.project}`);
  await become('completed');
  expect(await message(id)).toEqual([409, 'INVALID_TRANSITION', 'Esta obra está terminada. Reábrela para anular el uso.']);
  await become('cancelled');
  expect(await message(id)).toEqual([409, 'INVALID_TRANSITION', 'Esta obra está cancelada: sus usos ya no se anulan.']);
  await become('suspended');
  expect((await cancel(id)).status).toBe(200);
});

test('what a phone sends later goes up from the meter before, and sending the voided one again changes nothing', async () => {
  const person = await getAuthContext(await as('admin'));
  const send = async (operation: string, payload: object) => (await push(person, { schema_version: 1, device_id: 'phone', user_id: person.userId, organization_id: company.id, operations: [{ id: operation, type: 'equipment_event.create', created_at: '2026-01-26T12:00:00Z', payload: { ...payload, equipment_id: digger } }] }, db)).results[0]!.status;
  const [operation, wrong] = [randomUUID(), shift({ meter_value: '25080', project_id: company.project })];
  expect(await send(operation, wrong)).toBe('applied');
  await cancel(wrong.id);
  // The same operation, and the same use in another one.
  expect([await send(operation, wrong), await send(randomUUID(), wrong)]).toEqual(['applied', 'applied']);
  expect([await meter(), (await costs()).length, (await history())[0].voided_at]).toEqual(['2500', 2, expect.any(String)]);
  expect(await send(randomUUID(), shift({ meter_value: '2508' }))).toBe('applied');
  expect([await meter(), (await costs()).reduce((sum, { cents }) => sum + (cents as number), 0)]).toEqual(['2508', 2_000_00]);
});

test('a new use and the voiding of the one before, at the same time, leave one meter', async () => {
  for (let i = 0; i < 8; i++) {
    const machine = await create();
    const id = await use({}, machine);
    const [voided, added] = await Promise.all([cancel(id, {}, machine), register(shift({ meter_start: '2508', meter_value: '2510' }), machine)]);
    expect([added.status, await meter(machine)]).toEqual([201, '2510']);
    expect([200, 409]).toContain(voided.status);
  }
});

test('the database only accepts a whole voiding, and of a use', async () => {
  const id = await use();
  expect(await reason(run(sql`update equipment_events set voided_at = now() where id = ${id}`))).toContain('check constraint');
  expect(await reason(run(sql`update equipment_events set voided_at = now(), voided_by = 'user', void_reason = 'Prueba' where type = 'assignment'`))).toContain('check constraint');
});
