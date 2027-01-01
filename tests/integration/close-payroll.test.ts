import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { PUT as SAVE_LIST } from '@/app/api/attendance/route';
import { POST as CANCEL } from '@/app/api/payroll-periods/[id]/cancel/route';
import { POST as CLOSE } from '@/app/api/payroll-periods/[id]/close/route';
import { GET as READ } from '@/app/api/payroll-periods/[id]/route';
import { GET, POST } from '@/app/api/payroll-periods/route';
import type { Role } from '@/core/shared/permissions';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { currentIdentity } from '@/lib/server/session';
import { createCompany, signIn } from './fixtures';

vi.mock('@/lib/server/session', () => ({ currentIdentity: vi.fn(async () => null) }));

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
let company: Awaited<ReturnType<typeof createCompany>>;
let [jose, miguel, other] = ['', '', ''];
beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  vi.stubEnv('DATABASE_URL', url);
});
beforeEach(async () => {
  company = await createCompany(db);
  [jose, miguel, other] = [randomUUID(), randomUUID(), randomUUID()];
  await run(sql`insert into projects (id, organization_id, created_by, client_id, name, location, contract_cents, tax_rate, start_date, execution_days) select ${other}, organization_id, 'user', client_id, 'Otra obra', 'Puebla', 100, 0.16, '2026-01-05', 30 from projects where id = ${company.project}`);
  for (const [id, name, wage] of [[jose, 'José', 40_000], [miguel, 'Miguel', 35_000]]) {
    await run(sql`insert into employees (id, organization_id, created_by, name, kind, category, daily_wage_cents) values (${id}, ${company.id}, 'user', ${name}, 'site', 'Albañil', ${wage})`);
    await run(sql`insert into employee_projects (id, organization_id, created_by, employee_id, project_id, created_at) values (${randomUUID()}, ${company.id}, 'user', ${id}, ${company.project}, '2026-01-05T18:00:00Z')`);
  }
  await as('accountant');
});
afterAll(() => db.$client.end());

const as = async (role: Role, projects: string[] = []) => vi.mocked(currentIdentity).mockResolvedValue(await signIn(company, role, projects));
const run = async (query: ReturnType<typeof sql>) => (await company.run((tx) => tx.execute(query))).rows;
const answerOf = async (response: Promise<Response>) => { const answer = await response; return { status: answer.status, body: await answer.json() }; };
const send = (body: unknown, method = 'POST') => new Request('https://app.test/', { method, body: JSON.stringify(body) });
const at = (id: string) => ({ params: Promise.resolve({ id }) });
const open = (more = {}) => answerOf(POST(send({ id: randomUUID(), project_id: company.project, starts_on: '2026-01-13', ends_on: '2026-01-14', ...more })));
const read = (id: string) => answerOf(READ(new Request('https://app.test/'), at(id)));
type Day = { project?: string; fraction?: string; wage?: number; overtime?: string };
const work = (employee: string, day: string, { project = company.project, fraction = '1', wage = employee === jose ? 40_000 : 35_000, overtime = '0' }: Day = {}) =>
  run(sql`insert into attendance (id, organization_id, created_by, employee_id, project_id, work_date, day_fraction, daily_wage_cents, overtime_hours, overtime_rate_cents) values (${randomUUID()}, ${company.id}, 'user', ${employee}, ${project}, ${day}, ${fraction}::numeric, ${wage}, ${overtime}::numeric, 5000)`);
const close = (id: string, body: object) => answerOf(CLOSE(send({ version: 1, ...body }), at(id)));
const cancel = (id: string, version: number) => answerOf(CANCEL(send({ version }), at(id)));
const costs = () => run(sql`select project_id, budget_category_id, category, occurred_on::text as day, amount_cents::int as amount, source_type from cost_entries order by source_type, amount_cents`);
const advance = async (employee: string, amount: number) => { const id = randomUUID(); await run(sql`insert into salary_advances (id, organization_id, created_by, employee_id, amount_cents, given_on) values (${id}, ${company.id}, 'user', ${employee}, ${amount}, '2026-01-10')`); return id; };
const recovered = async (id: string) => (await run(sql`select recovered_cents::int as total from salary_advances where id = ${id}`))[0]!.total;
/** José works half a day in each project on the 13th, and both work the 14th. */
const twoDays = async () => {
  await work(jose, '2026-01-13', { fraction: '0.5' });
  await work(jose, '2026-01-13', { project: other, fraction: '0.5' });
  for (const [who, day] of [[jose, '2026-01-14'], [miguel, '2026-01-13'], [miguel, '2026-01-14']] as const) await work(who, day);
};

test('closing freezes the pay, takes the advances and charges each project and budget line', async () => {
  await twoDays();
  const line = randomUUID();
  await run(sql`insert into budget_categories (id, organization_id, created_by, project_id, name) values (${line}, ${company.id}, 'user', ${company.project}, 'Muros')`);
  await run(sql`update attendance set budget_category_id = ${line} where employee_id = ${miguel} and work_date = '2026-01-14'`);
  const [first, second] = [await advance(miguel, 10_000), await advance(miguel, 90_000)];
  const { body: draft } = await open({ project_id: null });
  expect(draft.net_cents).toBe(80_000);
  // They agreed to take only $300 of the $1,000 that Miguel owes.
  const { status, body } = await close(draft.id, { net_cents: 120_000, deductions: [{ employee_id: miguel, amount_cents: 30_000 }] });
  expect(status).toBe(200);
  expect(body).toMatchObject({ status: 'closed', version: 2, net_cents: 120_000, closed_at: expect.any(String) });
  expect(body.employees).toMatchObject([
    { id: expect.any(String), name: 'José', missing_days: [], signed_at: null, paid_at: null, pay: { full_days: 1, half_days: 2, gross_cents: 80_000, deductions_cents: 0, net_cents: 80_000 } },
    { id: expect.any(String), name: 'Miguel', pay: { full_days: 2, gross_cents: 70_000, deductions_cents: 30_000, net_cents: 40_000 } },
  ]);
  expect([await recovered(first), await recovered(second)]).toEqual([10_000, 20_000]);
  // The advance is no discount for the project: it pays the whole days.
  const cost = { project_id: company.project, budget_category_id: null, category: 'labor', day: '2026-01-14', source_type: 'payroll_item' };
  const charged = await costs();
  expect(charged).toHaveLength(4);
  expect(charged).toEqual(expect.arrayContaining([{ ...cost, project_id: other, amount: 20_000 }, { ...cost, amount: 35_000 }, { ...cost, budget_category_id: line, amount: 35_000 }, { ...cost, amount: 60_000 }]));
  expect(await run(sql`select distinct entity_id from change_log where entity_type = 'attendance'`)).toHaveLength(5);

  // Asking again changes nothing, and a wage that changes later does not either.
  await run(sql`update employees set daily_wage_cents = 1`);
  expect((await close(draft.id, { net_cents: 120_000 })).body).toEqual(body);
  expect((await read(draft.id)).body).toEqual(body);
  const list = async (status: string) => (await answerOf(GET(new Request(`https://app.test/?status=${status}`)))).body.data;
  expect([await list('draft'), await list('closed')]).toEqual([[], [expect.objectContaining({ id: draft.id, people: 2, net_cents: 120_000 })]]);
  expect(await costs()).toHaveLength(4);
  await as('admin');
  const entry = { employee_id: jose, version: 2, day_fraction: '0', overtime_hours: '0', entry_time: null, exit_time: null, budget_category_id: null };
  const late = await answerOf(SAVE_LIST(send({ project_id: company.project, date: '2026-01-14', reason: 'Se equivocó', entries: [entry] }, 'PUT')));
  expect(late.body.error.code).toBe('ATTENDANCE_ALREADY_PAID');
});

test.each(['resting', 'unavailable'])('it does not close while who is %s has days in no list', async (status) => {
  await work(jose, '2026-01-13');
  await work(jose, '2026-01-14');
  await run(sql`update employees set status = ${status} where id = ${miguel}`);
  const { body: draft } = await open();
  const refused = await close(draft.id, { net_cents: draft.net_cents });
  expect([refused.status, refused.body.error.code, Object.keys(refused.body.error.fields)]).toEqual([422, 'ATTENDANCE_INCOMPLETE', [miguel]]);
  expect((await read(draft.id)).body.status).toBe('draft');
});

test('it does not close with days in no list, before its last day, or with another total', async () => {
  await work(jose, '2026-01-13');
  await work(jose, '2026-01-14', { fraction: '0' });
  await work(miguel, '2026-01-13');
  const { body: draft } = await open();
  const refused = await close(draft.id, { net_cents: draft.net_cents });
  // The absence of José is in a list; the day of Miguel is not.
  expect([refused.status, refused.body.error]).toEqual([422, expect.objectContaining({ code: 'ATTENDANCE_INCOMPLETE', message: 'No se puede cerrar todavía. 1 persona tiene días sin lista.', fields: { [miguel]: 'Miguel: falta la lista del 14 ene 2026.' } })]);
  await work(miguel, '2026-01-14');
  const stale = await close(draft.id, { net_cents: draft.net_cents });
  expect([stale.body.error.code, stale.body.error.current.net_cents]).toEqual(['VERSION_CONFLICT', 110_000]);
  expect((await close(draft.id, { net_cents: 110_000, version: 7 })).body.error.code).toBe('VERSION_CONFLICT');
  expect(await costs()).toEqual([]);
  const { body: future } = await open({ starts_on: '2099-01-05', ends_on: '2099-01-10' });
  expect((await close(future.id, { net_cents: 0 })).body.error.code).toBe('INVALID_TRANSITION');
  await as('manager', [company.project]);
  expect((await close(draft.id, { net_cents: 110_000 })).status).toBe(403);
});

test('who closes with other amounts finds out that somebody closed first', async () => {
  await twoDays();
  await advance(jose, 20_000);
  const { body: draft } = await open();
  const agreed = { net_cents: draft.net_cents + 10_000, deductions: [{ employee_id: jose, amount_cents: 10_000 }] };
  const answers = await Promise.all([close(draft.id, { net_cents: draft.net_cents }), close(draft.id, agreed)]);
  expect(answers.map(({ status }) => status).sort()).toEqual([200, 409]);
  const [won, lost] = answers[0]!.status === 200 ? answers : [answers[1]!, answers[0]!];
  expect(lost!.body.error).toMatchObject({ code: 'VERSION_CONFLICT', message: 'Otra persona ya cerró este periodo con otros importes. Revísalo.' });
  expect((await read(draft.id)).body).toEqual(won!.body);
  // The same total with another agreement is not the same closing.
  expect((await close(draft.id, { net_cents: won!.body.net_cents, deductions: [{ employee_id: jose, amount_cents: 1 }] })).status).toBe(409);
});

test('repeating a closing that asked for more than what was owed changes nothing', async () => {
  await twoDays();
  await advance(jose, 1_000);
  const { body: draft } = await open();
  const asked = { net_cents: draft.net_cents, deductions: [{ employee_id: jose, amount_cents: 5_000 }] };
  const first = await close(draft.id, asked);
  expect(first.status).toBe(200);
  expect(await close(draft.id, asked)).toEqual(first);
});

test('two closings at the same time do not pay the same day', async () => {
  await twoDays();
  const owed = await advance(jose, 200_000);
  const drafts = [(await open()).body, (await open({ project_id: null })).body, (await open({ project_id: null })).body];
  const closed = await Promise.all(drafts.map((one) => close(one.id, { net_cents: one.net_cents })));
  const won = closed.filter(({ status }) => status === 200).map(({ body }) => body);
  const paid = won.flatMap(({ employees }) => employees).reduce((total: number, { pay }: { pay: { gross_cents: number } }) => total + pay.gross_cents, 0);
  const [{ total }] = await run(sql`select coalesce(sum(amount_cents), 0)::int as total from cost_entries`) as [{ total: number }];
  expect(won).toHaveLength(1);
  expect(total).toBe(paid);
  expect(await run(sql`select 1 from attendance a join payroll_items i on i.id = a.payroll_item_id where i.period_id <> ${won[0].id}`)).toEqual([]);
  expect(await recovered(owed)).toBe(won[0].employees[0].pay.deductions_cents);
});

test('cancelling gives back the days, the advances and the costs, unless someone signed or was paid', async () => {
  await twoDays();
  const owed = await advance(jose, 15_000);
  const { body: draft } = await open({ project_id: null });
  const { body: period } = await close(draft.id, { net_cents: draft.net_cents });
  expect((await cancel(period.id, 1)).body.error.code).toBe('VERSION_CONFLICT');
  const { body } = await cancel(period.id, 2);
  // Its slips stay as history.
  expect(body).toMatchObject({ status: 'cancelled', employees: [{ name: 'José' }, { name: 'Miguel' }] });
  expect((await cancel(period.id, 2)).body).toEqual(body);
  expect((await close(period.id, { net_cents: draft.net_cents, version: 3 })).body.error.code).toBe('INVALID_TRANSITION');
  expect(await recovered(owed)).toBe(0);
  expect((await costs()).reduce((total, { amount }) => total + Number(amount), 0)).toBe(0);
  const { body: again } = await open({ project_id: null });
  expect(again.net_cents).toBe(draft.net_cents);
  const { body: signed } = await close(again.id, { net_cents: again.net_cents });
  await run(sql`update payroll_items set signed_at = now() where id = ${signed.employees[0].id}`);
  expect((await cancel(again.id, 2)).body.error.code).toBe('INVALID_TRANSITION');
  expect((await cancel((await open()).body.id, 1)).body).toMatchObject({ status: 'cancelled', employees: [] });
});

test('it does not close when the pay of somebody changed and the total did not', async () => {
  await twoDays();
  await advance(miguel, 500_000);
  const { body: draft } = await open();
  expect(draft.employees[1].pay).toMatchObject({ gross_cents: 70_000, net_cents: 0 });
  await run(sql`update attendance set overtime_hours = 2, overtime_rate_cents = 5000 where employee_id = ${miguel} and work_date = '2026-01-14'`);
  const asked = { net_cents: draft.net_cents, seen: draft.seen };
  const stale = await close(draft.id, asked);
  expect([stale.status, stale.body.error]).toEqual([409, expect.objectContaining({ code: 'VERSION_CONFLICT', message: 'Cambiaron los días o los adelantos de alguien. Revísalos antes de cerrar.' })]);
  expect(await costs()).toEqual([]);
  const now = stale.body.error.current;
  expect(now).toMatchObject({ net_cents: draft.net_cents, employees: [{}, { pay: { gross_cents: 80_000, net_cents: 0 } }] });
  // Taking less of an advance is agreed over the draft that was seen.
  const agreed = { net_cents: now.net_cents + 10_000, seen: now.seen, deductions: [{ employee_id: miguel, amount_cents: 70_000 }] };
  expect((await close(draft.id, agreed)).status).toBe(200);
  // The answer was lost, and meanwhile everybody was paid.
  await run(sql`update payroll_items set signed_at = now(), paid_at = now()`);
  await run(sql`update payroll_periods set status = 'paid' where id = ${draft.id}`);
  expect(await close(draft.id, agreed)).toMatchObject({ status: 200, body: { status: 'paid' } });
});
