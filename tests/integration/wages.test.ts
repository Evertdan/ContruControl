import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { PUT as LIST } from '@/app/api/attendance/route';
import { PATCH } from '@/app/api/employees/[id]/route';
import { POST } from '@/app/api/employees/route';
import { POST as PUSH } from '@/app/api/sync/push/route';
import type { Role } from '@/core/shared/permissions';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { currentIdentity } from '@/lib/server/session';
import { createCompany, signIn } from './fixtures';

vi.mock('@/lib/server/session', () => ({ currentIdentity: vi.fn(async () => null) }));

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
let company: Awaited<ReturnType<typeof createCompany>>;
beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  vi.stubEnv('DATABASE_URL', url);
});
beforeEach(async () => {
  company = await createCompany(db);
  await as('manager');
});
afterAll(() => db.$client.end());

async function as(role: Role) {
  const session = await signIn(company, role, [company.project]);
  vi.mocked(currentIdentity).mockResolvedValue(session);
  return session;
}
const run = (query: ReturnType<typeof sql>) => company.run((tx) => tx.execute(query)).then(({ rows }) => rows);
const read = async (answer: Response) => ({ status: answer.status, body: await answer.json() });
const send = (method: string, body: object) => new Request('https://app.test/', { method, body: JSON.stringify(body) });
const terms = { kind: 'site', category: 'Fierrero', work_hours: '8', lunch_hours: '1', phone: null };
const jose = { name: 'José', ...terms, daily_wage_cents: 400_00, pays_overtime: true, overtime_rate_cents: 50_00 };
/** Registered on January 5, 2026, in the project. Moving that date leaves the version in 2. */
async function hire(body: object = {}): Promise<string> {
  const id = randomUUID();
  expect(await read(await POST(send('POST', { id, ...jose, project_ids: [company.project], ...body })))).toMatchObject({ status: 201 });
  await run(sql`update employees set created_at = '2026-01-05 12:00-06' where id = ${id}`);
  return id;
}
const edit = async (id: string, body: object, version = 2) => read(await PATCH(send('PATCH', { ...jose, version, ...body }), { params: Promise.resolve({ id }) }));
const list = async (id: string, date: string, more: object = {}) => expect((await LIST(send('PUT', { project_id: company.project, date, reason: 'Llegó tarde', entries: [{ employee_id: id, day_fraction: '1', ...more }] }))).status).toBe(200);
const frozen = () => run(sql`select work_date::text as day, daily_wage_cents::int as wage, overtime_rate_cents::int as rate from attendance order by work_date`);
const history = () => run(sql`select starts_on::text as day, daily_wage_cents::int as wage, overtime_rate_cents::int as rate from employee_wages order by starts_on`);

test('a list taken late pays the wage of the day worked, and the days already in a list keep theirs', async () => {
  const id = await hire();
  await list(id, '2026-01-20');
  expect(await edit(id, { daily_wage_cents: 450_00, overtime_rate_cents: 60_00, wage_from: '2026-01-12' })).toMatchObject({ status: 200, body: { daily_wage_cents: 450_00 } });
  for (const date of ['2026-01-02', '2026-01-10', '2026-01-12', '2026-01-21']) await list(id, date);
  expect(await frozen()).toEqual([
    { day: '2026-01-02', wage: 400_00, rate: 50_00 }, { day: '2026-01-10', wage: 400_00, rate: 50_00 },
    { day: '2026-01-12', wage: 450_00, rate: 60_00 }, { day: '2026-01-20', wage: 400_00, rate: 50_00 }, { day: '2026-01-21', wage: 450_00, rate: 60_00 },
  ]);
  // Correcting a day does not take the new wage either.
  await list(id, '2026-01-20', { version: 1, day_fraction: '0.5' });
  expect(await run(sql`select daily_wage_cents::int as wage from attendance where work_date = '2026-01-20'`)).toEqual([{ wage: 400_00 }]);
});

test('a list that a phone sends late also has the wage of the day worked, and the phone never sees it', async () => {
  const id = await hire();
  await edit(id, { daily_wage_cents: 450_00, wage_from: '2026-01-12' });
  const { userId } = await as('resident');
  const operation = (date: string) => ({ id: randomUUID(), type: 'attendance.upsert', created_at: new Date().toISOString(), depends_on: [], payload: { id: randomUUID(), project_id: company.project, date, reason: null, entries: [{ employee_id: id, version: null, day_fraction: '1' }] } });
  const answer = await read(await PUSH(send('POST', { device_id: 'phone', schema_version: 1, user_id: userId, organization_id: company.id, operations: [operation('2026-01-10'), operation('2026-01-13')] })));
  expect(answer.body.results.map(({ status }: { status: string }) => status)).toEqual(['applied', 'applied']);
  expect(JSON.stringify(answer.body)).not.toMatch(/cents|wage/);
  expect((await frozen()).map(({ wage }) => wage)).toEqual([400_00, 450_00]);
});

test('a wage starts today unless it says another day, never in the future nor before the worker was registered', async () => {
  const id = await hire();
  const [{ today }] = await run(sql`select (now() at time zone timezone)::date::text as today from organizations where id = ${company.id}`) as [{ today: string }];
  const from = async (wage_from: string) => (await edit(id, { daily_wage_cents: 450_00, wage_from })).body.error?.fields.wage_from;
  expect([await from('2999-01-01'), await from('2026-01-04'), await from('x')]).toEqual(['La fecha no puede ser futura.', 'Elige el 5 ene 2026 o un día posterior: ese día se registró.', 'Elige desde qué día.']);
  expect(await history()).toEqual([{ day: '2000-01-01', wage: 400_00, rate: 50_00 }]);
  expect((await edit(id, { daily_wage_cents: 450_00 })).status).toBe(200);
  expect(await history()).toEqual([{ day: '2000-01-01', wage: 400_00, rate: 50_00 }, { day: today, wage: 450_00, rate: 50_00 }]);
  expect((await edit(id, { daily_wage_cents: 450_00, phone: '7715550121' }, 3)).status).toBe(200);
  expect(await history()).toHaveLength(2);
});

test('two changes from the same day leave the last one, and the audit keeps both', async () => {
  const id = await hire();
  const change = (daily_wage_cents: number, version: number, wage_from = '2026-01-12') => edit(id, { daily_wage_cents, wage_from }, version);
  await change(450_00, 2);
  expect((await change(450_00, 2)).body.version).toBe(3); // the answer was lost
  await change(460_00, 3);
  expect((await history()).map(({ day, wage }) => [day, wage])).toEqual([['2000-01-01', 400_00], ['2026-01-12', 460_00]]);
  const said = await run(sql`select changes -> 'daily_wage_cents' as wage, changes -> 'lines' ->> 'to' as history, summary from audit_log where entity_type = 'employee' and changes -> 'daily_wage_cents' ->> 'from' is not null order by created_at`);
  expect(said.map(({ wage }) => wage)).toEqual([{ from: 400_00, to: 450_00 }, { from: 450_00, to: 460_00 }]);
  for (const { history: text, summary } of said) expect([text, summary]).toEqual([expect.stringContaining('2026-01-12'), 'Editó a José del personal.']);
  // From an earlier day, it also rules the days of the later ones.
  await change(430_00, 4, '2026-01-08');
  expect((await history()).map(({ day, wage }) => [day, wage])).toEqual([['2000-01-01', 400_00], ['2026-01-08', 430_00]]);
  // From the first day it corrects what was captured wrong, also for the lists of before.
  await change(420_00, 5, '2026-01-05');
  expect((await history()).map(({ day, wage }) => [day, wage])).toEqual([['2000-01-01', 420_00]]);
});

test('extra hours of a day when the worker had no rate take the current one', async () => {
  const id = await hire({ pays_overtime: false, overtime_rate_cents: null });
  await list(id, '2026-01-09');
  await edit(id, { wage_from: '2026-01-12' });
  await list(id, '2026-01-08', { overtime_hours: '2' });
  await list(id, '2026-01-09', { version: 1, overtime_hours: '2' });
  expect((await frozen()).map(({ rate }) => rate)).toEqual([50_00, 50_00]);
});

test('only who writes workers changes a wage, and another company does not see its history', async () => {
  const id = await hire();
  for (const role of ['resident', 'accountant'] as const) {
    await as(role);
    expect((await edit(id, { daily_wage_cents: 1, wage_from: '2026-01-12' })).status).toBe(403);
  }
  expect(await history()).toHaveLength(1);
  company = await createCompany(db);
  expect(await history()).toEqual([]);
});

const days = async () => (await history()).map(({ day, wage, rate }) => [day, wage, rate]);
const first = ['2000-01-01', 400_00, 50_00];

test('the extra hour and the wage have their own days, and the audit keeps every wage that was replaced', async () => {
  const id = await hire();
  await edit(id, { daily_wage_cents: 430_00, wage_from: '2026-01-12' }, 2);
  await edit(id, { daily_wage_cents: 450_00, wage_from: '2026-01-15' }, 3);
  // From before both, only the extra hour changes.
  await edit(id, { daily_wage_cents: 450_00, overtime_rate_cents: 70_00, wage_from: '2026-01-08' }, 4);
  expect(await days()).toEqual([first, ['2026-01-08', 400_00, 70_00], ['2026-01-12', 430_00, 70_00], ['2026-01-15', 450_00, 70_00]]);
  await edit(id, { daily_wage_cents: 460_00, overtime_rate_cents: 70_00, wage_from: '2026-01-10' }, 5);
  expect(await days()).toEqual([first, ['2026-01-08', 400_00, 70_00], ['2026-01-10', 460_00, 70_00]]);
  const [last] = await run(sql`select changes -> 'lines' ->> 'from' as before from audit_log where entity_type = 'employee' order by created_at desc limit 1`);
  for (const text of ['2026-01-12', '43000', '2026-01-15', '45000']) expect(last!.before).toContain(text);
});

test('a wage that an older version of the app wrote without its history is repaired from today by any save', async () => {
  const id = await hire();
  await run(sql`update employees set daily_wage_cents = 47000 where id = ${id}`);
  const [{ today }] = await run(sql`select (now() at time zone timezone)::date::text as today from organizations where id = ${company.id}`) as [{ today: string }];
  expect((await edit(id, { daily_wage_cents: 470_00 }, 3)).status).toBe(200);
  expect(await days()).toEqual([first, [today, 470_00, 50_00]]);
  // And whoever that version registered has no history at all.
  await run(sql`delete from employee_wages`);
  await edit(id, { daily_wage_cents: 470_00, phone: '7715550121' }, 4);
  expect(await days()).toEqual([['2000-01-01', 470_00, 50_00]]);
});
