import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { getAuthContext, type AuthContext } from '@/core/access/application/get-auth-context';
import { assignEquipment } from '@/core/equipment/application/assign';
import { registerEvent } from '@/core/equipment/application/events';
import type { Role } from '@/core/shared/permissions';
import { push } from '@/core/sync/application/push';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { createCompany, signIn } from './fixtures';

const db = createDatabase(process.env.INTEGRATION_DATABASE_URL!);
let [company, other, machine] = [] as unknown as [Awaited<ReturnType<typeof createCompany>>, string, string];
const run = async (query: ReturnType<typeof sql>) => (await company.run((tx) => tx.execute(query))).rows;
const who = async (role: Role, projects: string[] = [company.project]) => getAuthContext(await signIn(company, role, projects), db);
async function add(table: string, fields: Record<string, unknown>) {
  const all = Object.entries({ id: randomUUID(), organization_id: company.id, created_by: 'user', ...fields });
  const [{ id }] = (await run(sql`insert into ${sql.identifier(table)} (${sql.join(all.map(([name]) => sql.identifier(name)), sql`, `)}) values (${sql.join(all.map(([, value]) => sql`${value}`), sql`, `)}) returning id`)) as [{ id: string }];
  return id;
}
beforeAll(() => applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!));
beforeEach(async () => {
  company = await createCompany(db);
  const [{ client_id }] = (await run(sql`select client_id from projects where id = ${company.project}`)) as [{ client_id: string }];
  other = await add('projects', { client_id, name: 'Otra obra', location: 'Puebla', contract_cents: 100, tax_rate: 0.16, start_date: '2026-01-05', execution_days: 30 });
  machine = await add('equipment', { name: 'Retro', kind: 'machinery', ownership: 'owned', monthly_cost_cents: 40_000_00, monthly_hours: 160, maintenance_interval: 500, meter_unit: 'hours', meter_value: '0', project_id: company.project });
  await add('equipment_events', { equipment_id: machine, project_id: company.project, type: 'assignment', occurred_on: '2026-01-05', meter_value: '0' });
});
afterAll(() => db.$client.end());

const use = (more = {}) => ({ id: randomUUID(), type: 'usage', meter_start: '0', meter_value: '8', occurred_on: '2026-01-26', ...more });
const failure = (more = {}) => ({ id: randomUUID(), type: 'failure', failure_type: 'mechanical', severity: 'minor', description: 'Ruido raro', occurred_on: '2026-01-26', ...more });
const moveOn = async (day: string) => assignEquipment(await who('admin'), machine, { id: randomUUID(), type: 'assignment', version: 1, project_id: other, occurred_on: day }, db);
async function send(person: AuthContext, ...events: { id: string }[]) {
  const operations = events.map((one) => ({ id: one.id, type: 'equipment_event.create', created_at: '2026-01-26T12:00:00Z', payload: { ...one, equipment_id: machine } }));
  const { results } = await push(person, { schema_version: 1, device_id: 'phone', user_id: person.userId, organization_id: company.id, operations }, db);
  return results.map((one) => ('error' in one ? one.error.code : one.status));
}
const places = async () => (await run(sql`select project_id from equipment_events where type <> 'assignment' order by created_at`)).map((one) => one.project_id);

test('what a resident captured without a signal is saved where the machine was, although it already left', async () => {
  const resident = await who('resident');
  await moveOn('2026-01-27');
  const captured = [use(), use({ meter_start: '8', meter_value: '9', project_id: company.project }), failure({ severity: 'critical' })];
  expect(await send(resident, ...captured)).toEqual(['applied', 'applied', 'applied']);
  expect(await places()).toEqual([company.project, company.project, company.project]);
  expect(await run(sql`select project_id, sum(amount_cents)::int as cents from cost_entries group by 1`)).toEqual([{ project_id: company.project, cents: 2_250_00 }]);
  expect(await run(sql`select status, project_id from equipment where id = ${machine}`)).toEqual([{ status: 'failure', project_id: other }]);
  // The answer says nothing of the project where it is now.
  expect(await registerEvent(resident, machine, captured[0], db)).toEqual({ record: { id: machine }, created: false });
});

test('the office charges the project of that day, and the new one on the day that it moved', async () => {
  const admin = await who('admin');
  await moveOn('2026-01-27');
  expect(await send(admin, use(), use({ meter_start: '8', meter_value: '9', occurred_on: '2026-01-27' }), use({ meter_start: '9', meter_value: '10', occurred_on: '2026-01-02' }))).toEqual(['applied', 'applied', 'applied']);
  expect(await places()).toEqual([company.project, other, company.project]);
  expect(await send(await who('resident'), failure({ occurred_on: '2026-01-27' }))).toEqual(['applied']);
  expect((await places()).at(-1)).toBe(company.project);
});

test('nobody registers what happened when the machine was not in their project', async () => {
  await moveOn('2026-01-20');
  expect(await send(await who('resident'), use(), failure(), use({ project_id: company.project }))).toEqual(['NOT_FOUND', 'NOT_FOUND', 'NOT_FOUND']);
  expect(await places()).toEqual([]);
});

test('who has the machine now does not charge to their project a day when it was in another', async () => {
  await moveOn('2026-01-27');
  expect(await send(await who('resident', [other]), use(), failure(), use({ occurred_on: '2026-01-27' }))).toEqual(['VALIDATION_FAILED', 'VALIDATION_FAILED', 'applied']);
  expect(await places()).toEqual([other]);
  // Neither when the phone says the project, as its form does. The same for a manager.
  for (const role of ['resident', 'manager'] as const) expect(await send(await who(role, [other]), use({ meter_start: '8', meter_value: '9', project_id: other }), use({ meter_start: '8', meter_value: '9', project_id: null }))).toEqual(['VALIDATION_FAILED', 'VALIDATION_FAILED']);
  expect(await places()).toEqual([other]);
});

test('only an admin registers without a project the work of a machine that has one', async () => {
  const nowhere = use({ project_id: null });
  for (const role of ['resident', 'manager'] as const) {
    await expect(registerEvent(await who(role), machine, nowhere, db)).rejects.toMatchObject({ code: 'VALIDATION_FAILED', message: 'Este equipo está asignado a una obra. Solo un Admin registra su uso sin obra.', fields: { project_id: 'Elige la obra donde trabajó.' } });
    expect(await send(await who(role), use({ project_id: null }))).toEqual(['VALIDATION_FAILED']);
  }
  expect(await places()).toEqual([]);
  const admin = await who('admin');
  expect(await registerEvent(admin, machine, nowhere, db)).toMatchObject({ created: true });
  expect([await places(), await run(sql`select 1 from cost_entries`)]).toEqual([[null], []]);
});

test('whoever could use it without a project the day that it was in none still can, and what was saved before is not refused', async () => {
  const resident = await who('resident');
  await assignEquipment(await who('admin'), machine, { id: randomUUID(), type: 'assignment', version: 1, project_id: null, occurred_on: '2026-01-27' }, db);
  const captured = use({ project_id: null, occurred_on: '2026-01-27' });
  expect(await send(resident, captured, use({ meter_start: '8', meter_value: '9', project_id: null }))).toEqual(['applied', 'VALIDATION_FAILED']);
  expect(await places()).toEqual([null]);
  // Saved when it was allowed: its answer was lost, and it is sent again.
  await run(sql`update equipment_events set occurred_on = '2026-01-26' where id = ${captured.id}`);
  expect(await registerEvent(resident, machine, { ...captured, occurred_on: '2026-01-26' }, db)).toMatchObject({ created: false });
});

test('a manager registers from the phone in their projects, and in no other', async () => {
  const manager = await who('manager');
  expect(await send(manager, use(), failure({ severity: 'critical' }))).toEqual(['applied', 'applied']);
  expect(await send(await who('manager', [other]), use({ meter_start: '8', meter_value: '9' }), failure(), use({ meter_start: '8', meter_value: '9', project_id: other }))).toEqual(['NOT_FOUND', 'NOT_FOUND', 'NOT_FOUND']);
  const fuel = (more = {}) => ({ id: randomUUID(), type: 'fuel', liters: '40', total_cents: 1_000_00, payment_method: 'cash', has_invoice: false, occurred_on: '2026-01-26', ...more });
  await expect(registerEvent(manager, machine, fuel({ project_id: other }), db)).rejects.toMatchObject({ status: expect.toBeOneOf([403, 404]) });
  await expect(registerEvent(await who('manager', [other]), machine, fuel({ project_id: other }), db)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  expect(await places()).toEqual([company.project, company.project]);
});

test('a use, a failure and a free service at the same time do not wait for each other', async () => {
  const admin = await who('admin');
  const service = () => ({ id: randomUUID(), type: 'maintenance', service_type: 'preventive', description: 'Engrasado', meter_value: '100', total_cents: 0, occurred_on: '2026-01-26' });
  const seen: string[] = [];
  for (let i = 0; i < 12; i++) {
    await run(sql`update equipment set meter_value = 0 where id = ${machine}`);
    for (const event of [failure(), service()]) {
      const answers = await Promise.allSettled([registerEvent(admin, machine, use(), db), registerEvent(admin, machine, event, db)]);
      // The meter may refuse the one that arrives second, and that is an answer.
      for (const one of answers) if (one.status === 'rejected' && one.reason.code !== 'VALIDATION_FAILED') seen.push(String(one.reason.cause?.code ?? one.reason));
    }
  }
  expect(seen).toEqual([]);
});
