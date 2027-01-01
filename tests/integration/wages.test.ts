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
/** When the rules start, so these tests do not depend on the day when they run. The first amounts are the ones of the base. */
type Year = { starts_on: string; wages_from?: string; general?: number };
let years: Year[];
vi.mock('@/db/labor', async (original) => {
  const actual = await original<typeof import('@/db/labor')>();
  return { ...actual, readLaborRules: async (tx: Parameters<typeof actual.readLaborRules>[0]) => {
    const first = (await actual.readLaborRules(tx))[0]!;
    return years.map(({ general = first.minimum_cents.general, wages_from = '2999-01-01', starts_on }) => ({ ...first, starts_on, wages_from, minimum_cents: { ...first.minimum_cents, general } }));
  } };
});

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
let company: Awaited<ReturnType<typeof createCompany>>;
beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  vi.stubEnv('DATABASE_URL', url);
});
beforeEach(async () => {
  years = [{ starts_on: '2026-01-10' }];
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

const setCompany = (zone: string, rest: boolean | null) => run(sql`update organizations set wage_zone = ${zone}, wage_includes_rest = ${rest} where id = ${company.id}`);
const register = async (body: object) => read(await POST(send('POST', { id: randomUUID(), ...jose, ...body })));

test.each([
  ['general', false, 348_12, '$348.12 por día'], ['general', true, 406_14, '$406.14 por día, con el descanso incluido'],
  ['border', false, 462_91, '$462.91 por día'], ['border', true, 540_07, '$540.07 por día, con el descanso incluido'],
])('in the %s zone, with the rest included %s, less than %i cents is not saved', async (zone, rest, cents, said) => {
  await setCompany(zone, rest);
  const fields = { daily_wage_cents: `El sueldo mínimo de tu zona es de ${said}.` };
  const low = await register({ daily_wage_cents: cents - 1 });
  expect([low.status, low.body.error.fields]).toEqual([422, fields]);
  const { status, body } = await register({ daily_wage_cents: cents });
  expect([status, body.warnings]).toEqual([201, undefined]);
  await run(sql`update employees set created_at = '2026-01-05 12:00-06'`);
  expect((await edit(body.id, { daily_wage_cents: cents - 1, wage_from: '2026-01-10' })).body.error.fields).toEqual(fields);
  expect(await history()).toEqual([{ day: '2000-01-01', wage: cents, rate: 50_00 }]);
});

test('what the worker says about the rest counts before what the company says, and nobody guesses without an answer', async () => {
  const wage = async (wage_includes_rest: boolean | null) => (await register({ daily_wage_cents: 400_00, wage_includes_rest })).status;
  expect([await wage(null), await wage(false), await wage(true)]).toEqual([201, 201, 422]);
  await setCompany('general', true);
  expect([await wage(null), await wage(false), await wage(true)]).toEqual([422, 201, 422]);
});

test('less than the minimum of the trade is saved with a warning, also when the answer was lost', async () => {
  const warnings = ['El sueldo es menor que el mínimo de su oficio: $401.60 por día.'];
  const id = randomUUID();
  const mason = { id, trade: 'mason', daily_wage_cents: 401_59 };
  expect(await register(mason)).toMatchObject({ status: 201, body: { trade: 'mason', warnings } });
  expect(await register(mason)).toMatchObject({ status: 200, body: { warnings } });
  expect((await register({ ...mason, id: randomUUID(), daily_wage_cents: 401_60 })).body.warnings).toBeUndefined();
  expect((await register({ ...mason, id: randomUUID(), daily_wage_cents: 468_53, wage_includes_rest: true })).body.warnings).toEqual(['El sueldo es menor que el mínimo de su oficio: $468.54 por día, con el descanso incluido.']);
  for (const trade of ['smith', 'toString']) expect((await register({ trade })).body.error.fields).toEqual({ trade: 'Elige un oficio de la lista.' });
  const change = { trade: 'mason', daily_wage_cents: 401_58 };
  expect((await edit(id, change, 1)).body.warnings).toEqual(warnings);
  expect((await edit(id, change, 1)).body).toMatchObject({ version: 2, warnings });
  // At the border the zone asks for more than the trade.
  await setCompany('border', false);
  expect((await register({ ...mason, id: randomUUID(), daily_wage_cents: 462_90 })).status).toBe(422);
  expect((await register({ ...mason, id: randomUUID(), daily_wage_cents: 462_91 })).body.warnings).toBeUndefined();
});

test('a wage is not under the minimum of any day since it starts, whatever day it says', async () => {
  const low = { daily_wage_cents: 300_00, wage_from: '2026-01-09' };
  years = [{ starts_on: '2999-01-01' }]; // today is still before the first rules
  const old = await edit(await hire(), low);
  expect([old.status, old.body.warnings]).toEqual([200, undefined]);
  years = [{ starts_on: '2026-01-10' }];
  const id = await hire();
  const said = async (body: object) => (await edit(id, body)).body.error?.fields;
  expect(await said(low)).toEqual({ daily_wage_cents: 'El sueldo mínimo de tu zona es de $348.12 por día desde el 10 ene 2026.' });
  // The second year asks for more; the third one repeats its amounts, so it is not the reason.
  years = [{ starts_on: '2026-01-10' }, { starts_on: '2026-02-01', general: 380_00 }, { starts_on: '2026-03-01', general: 380_00 }, { starts_on: '2999-01-01', general: 900_00 }];
  for (const daily_wage_cents of [300_00, 360_00]) expect(await said({ daily_wage_cents, wage_from: '2026-01-12' })).toEqual({ daily_wage_cents: 'El sueldo mínimo de tu zona es de $380.00 por día desde el 1 feb 2026.' });
  expect(await said({ daily_wage_cents: 360_00, wage_from: '2026-02-01' })).toEqual({ daily_wage_cents: 'El sueldo mínimo de tu zona es de $380.00 por día.' });
  expect(await said({ daily_wage_cents: 380_00, wage_from: '2026-01-12' })).toBeUndefined();
});

test('an old low wage does not stop a new phone, and is told when the wage, the trade or the rest change', async () => {
  const id = await hire();
  await run(sql`update employees set daily_wage_cents = 30000, trade = 'mason', wage_includes_rest = false where id = ${id}`);
  const low = { daily_wage_cents: 300_00 };
  // The app that was open before does not send the trade nor the rest: they stay.
  const saved = await edit(id, { ...low, phone: '7715550121', overtime_rate_cents: 70_00 }, 3);
  expect(saved).toMatchObject({ status: 200, body: { phone: '7715550121', trade: 'mason', wage_includes_rest: false } });
  expect(saved.body.warnings).toBeUndefined();
  for (const change of [{ daily_wage_cents: 310_00 }, { trade: null }, { wage_includes_rest: null }]) expect((await edit(id, { ...low, overtime_rate_cents: 70_00, ...change }, 4)).body.error.fields).toEqual({ daily_wage_cents: 'El sueldo mínimo de tu zona es de $348.12 por día.' });
  expect((await edit(id, { trade: '', wage_includes_rest: null }, 4)).body).toMatchObject({ daily_wage_cents: 400_00, trade: null, wage_includes_rest: null });
});

test('a year without published wages uses the last ones and says it', async () => {
  years = [{ starts_on: '2026-01-10', wages_from: '2025-01-01' }];
  const [{ year }] = await run(sql`select extract(year from now() at time zone timezone)::int as year from organizations where id = ${company.id}`) as [{ year: number }];
  expect((await register({})).body.warnings).toEqual([`Todavía no tenemos los sueldos mínimos de ${year}. Lo comparamos con los de 2025.`]);
});

const days = async () => (await history()).map(({ day, wage, rate }) => [day, wage, rate]);
const first = ['2000-01-01', 400_00, 50_00];

test('a raise saved with another day is given its real one, and its late lists follow it', async () => {
  const id = await hire();
  const raise = { daily_wage_cents: 450_00, overtime_rate_cents: 60_00 };
  await edit(id, { ...raise, wage_from: '2026-01-15' });
  const moved = await edit(id, { ...raise, wage_from: '2026-01-12' }, 3);
  expect(moved).toMatchObject({ status: 200, body: { version: 4, wages: [{ starts_on: null, daily_wage_cents: 400_00, overtime_rate_cents: 50_00 }, { starts_on: '2026-01-12', daily_wage_cents: 450_00, overtime_rate_cents: 60_00 }] } });
  expect(await days()).toEqual([first, ['2026-01-12', 450_00, 60_00]]);
  await list(id, '2026-01-13');
  expect(await frozen()).toEqual([{ day: '2026-01-13', wage: 450_00, rate: 60_00 }]);
  await edit(id, { ...raise, wage_from: '2026-01-20' }, 4);
  expect(await days()).toEqual([first, ['2026-01-20', 450_00, 60_00]]);
  await list(id, '2026-01-19');
  expect((await frozen()).map(({ wage }) => wage)).toEqual([450_00, 400_00]);
  expect((await edit(id, { ...raise, wage_from: '2999-01-01' }, 5)).body.error.fields).toEqual({ wage_from: 'La fecha no puede ser futura.' });
});

test('the first wage does not move, and a day asked with an old version is a conflict unless it is already saved', async () => {
  const id = await hire();
  expect((await edit(id, { wage_from: '2026-01-12' })).body.error.fields).toEqual({ wage_from: 'Es su primer sueldo: vale desde el principio.' });
  expect((await edit(id, { wage_from: '2026-01-05' })).body.version).toBe(2);
  const raise = { daily_wage_cents: 450_00, wage_from: '2026-01-12' };
  await edit(id, raise);
  expect((await edit(id, raise)).body.version).toBe(3); // the answer was lost
  expect(await edit(id, { ...raise, wage_from: '2026-01-13' })).toMatchObject({ status: 409, body: { error: { code: 'VERSION_CONFLICT' } } });
  // The same with only the extra hour: asking again does not take it as another day for the wage.
  const rate = { ...raise, overtime_rate_cents: 70_00, wage_from: '2026-01-20' };
  await edit(id, rate, 3);
  expect((await edit(id, rate, 3)).body.version).toBe(4);
  expect(await days()).toEqual([first, ['2026-01-12', 450_00, 50_00], ['2026-01-20', 450_00, 70_00]]);
});

test('moving a raise later does not leave the days before it under the minimum', async () => {
  years = [{ starts_on: '2026-01-12' }];
  const id = await hire();
  await run(sql`update employees set daily_wage_cents = 30000 where id = ${id}`);
  await run(sql`update employee_wages set daily_wage_cents = 30000`);
  expect((await edit(id, { wage_from: '2026-01-12' }, 3)).status).toBe(200);
  expect((await edit(id, { wage_from: '2026-01-20' }, 4)).body.error.fields).toEqual({ wage_from: 'Del 12 ene 2026 al 19 ene 2026 volvería a ganar $300.00, menos que el mínimo de tu zona.' });
});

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
