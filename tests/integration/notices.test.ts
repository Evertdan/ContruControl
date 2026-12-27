import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { watchAll } from '@/core/notifications/application/watch';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import * as notifications from '@/db/notifications';
import { createCompany, signIn } from './fixtures';

const db = createDatabase(process.env.INTEGRATION_DATABASE_URL!);
let company: Awaited<ReturnType<typeof createCompany>>;
beforeAll(() => applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!));
beforeEach(async () => { company = await createCompany(db); });
afterAll(() => db.$client.end());

const run = async (query: ReturnType<typeof sql>, where = company) => (await where.run((tx) => tx.execute(query))).rows;
/** An account due this many days from today, for the company. */
async function account(days: number, name = 'Familia García') {
  const id = randomUUID();
  await run(sql`insert into receivables (id, organization_id, created_by, debtor_name, project_id, source_type, description, due_date, subtotal_cents, tax_cents, total_cents)
    select ${id}, id, 'user', ${name}, ${company.project}, 'advance', 'Anticipo', (now() at time zone timezone)::date + ${days}::int, 10000, 1600, 11600 from organizations where id = ${company.id}`);
  return id;
}
const expense = async (more: { approver?: string; author?: string } = {}) => {
  const id = randomUUID();
  await run(sql`insert into transactions (id, organization_id, created_by, type, folio, project_id, category, description, occurred_on, subtotal_cents, tax_cents, total_cents, payment_method, has_invoice, status, required_approver)
    values (${id}, ${company.id}, ${more.author ?? 'someone'}, 'expense', ${id}, ${company.project}, 'materials', 'Renta de retro', '2026-01-10', 500000, 0, 500000, 'cash', false, 'pending', ${more.approver ?? 'manager'})`);
  return id;
};
const told = (userId: string, where = company) => run(sql`select title, severity, type, read_at is not null as read, resolved_at is not null as resolved from notifications where user_id = ${userId} order by title`, where);
const titles = async (userId: string) => (await told(userId)).map(({ title }) => title);

test('each role is told only what the guide says', async () => {
  const people = Object.fromEntries(await Promise.all((['admin', 'manager', 'resident', 'accountant'] as const).map(async (role) => [role, (await signIn(company, role, [company.project])).userId]))) as Record<'admin' | 'manager' | 'resident' | 'accountant', string>;
  await account(2);
  await expense();
  await expense({ approver: 'admin' });
  await run(sql`insert into budget_categories (id, organization_id, created_by, project_id, name) values (${randomUUID()}, ${company.id}, 'user', ${company.project}, 'Cimentación')`);
  await run(sql`insert into cost_entries (id, organization_id, created_by, project_id, budget_category_id, category, occurred_on, amount_cents, source_type, source_id) select gen_random_uuid(), ${company.id}, 'user', project_id, id, 'materials', '2026-01-10', 350000, 'transaction', gen_random_uuid() from budget_categories`);
  await watchAll(db, [company.id]);
  expect(await titles(people.admin)).toEqual(['Cimentación excede su presupuesto', 'Cobro por vencer', 'Gasto por autorizar', 'Gasto por autorizar']);
  expect(await titles(people.manager)).toEqual(['Cimentación excede su presupuesto', 'Gasto por autorizar']);
  expect(await titles(people.accountant)).toEqual(['Cobro por vencer']);
  expect(await titles(people.resident)).toEqual([]);
});

test('the same one is not told twice, read or not, and it closes when it ends', async () => {
  const { userId } = await signIn(company, 'admin');
  const id = await account(5);
  await watchAll(db, [company.id]);
  await run(sql`update notifications set read_at = now()`);
  await watchAll(db, [company.id]);
  expect(await told(userId)).toEqual([{ title: 'Cobro próximo', severity: 'warning', type: 'receivables', read: true, resolved: false }]);
  await run(sql`update receivables set status = 'paid', paid_cents = total_cents where id = ${id}`);
  await watchAll(db, [company.id]);
  expect(await told(userId)).toMatchObject([{ read: true, resolved: true }]);
});

test('a collection that cannot wait is told again, and the first notice closes', async () => {
  const { userId } = await signIn(company, 'admin');
  const id = await account(5);
  await watchAll(db, [company.id]);
  await run(sql`update receivables set due_date = due_date - 6 where id = ${id}`);
  await watchAll(db, [company.id]);
  expect(await told(userId)).toMatchObject([{ title: 'Cobro próximo', resolved: true }, { title: 'Cobro vencido', severity: 'critical', resolved: false }]);
});

test('what ended and starts again is news', async () => {
  const { userId } = await signIn(company, 'manager', [company.project]);
  const id = await expense();
  await watchAll(db, [company.id]);
  await run(sql`update notifications set read_at = now()`);
  await run(sql`update transactions set status = 'approved' where id = ${id}`);
  await watchAll(db, [company.id]);
  await run(sql`update transactions set status = 'pending' where id = ${id}`);
  await watchAll(db, [company.id]);
  expect(await told(userId)).toMatchObject([{ title: 'Gasto por autorizar', read: false, resolved: false }]);
});

test('more than ten are told, nobody hears of another company, and who left hears nothing', async () => {
  const { userId } = await signIn(company, 'admin');
  const other = await createCompany(db);
  const stranger = await signIn(other, 'admin');
  const gone = await signIn(company, 'accountant');
  await run(sql`update team_members set status = 'revoked' where user_id = ${gone.userId}`);
  for (let i = 0; i < 12; i += 1) await account(1, `Cliente ${i}`);
  await Promise.all([watchAll(db, [company.id]), watchAll(db, [company.id, other.id])]);
  expect(await told(userId)).toHaveLength(12);
  expect(await told(stranger.userId, other)).toEqual([]);
  expect(await told(gone.userId)).toEqual([]);
});

test('a notice of what somebody did does not close by itself', async () => {
  const { userId } = await signIn(company, 'admin');
  await run(sql`insert into notifications (id, organization_id, created_by, user_id, type, severity, title, dedupe_key) values (${randomUUID()}, ${company.id}, 'system', ${userId}, 'approvals', 'info', 'Gasto autorizado', 'approvals:expense:x')`);
  await watchAll(db, [company.id]);
  expect(await told(userId)).toMatchObject([{ resolved: false }]);
});

test('an open one follows the data without being told again', async () => {
  const { userId } = await signIn(company, 'admin');
  const id = await account(1);
  await watchAll(db, [company.id]);
  await run(sql`update notifications set read_at = now(), title = 'Texto anterior'`);
  await run(sql`update receivables set status = 'partial', paid_cents = 1600 where id = ${id}`);
  await watchAll(db, [company.id]);
  expect(await told(userId)).toMatchObject([{ title: 'Cobro por vencer', read: true, resolved: false }]);
  expect(await run(sql`select body like '%$100.00%' as fresh from notifications`)).toEqual([{ fresh: true }]);
});

test('the list of the day that nobody took is told, and closes when it is taken', async () => {
  const { userId } = await signIn(company, 'manager', [company.project]);
  const [{ zone, sunday }] = (await run(sql`
    select name as zone, extract(isodow from now() at time zone name) = 7 as sunday from pg_timezone_names where name ~ '^Etc/GMT[+-]' and extract(hour from now() at time zone name) between 10 and 22 order by extract(isodow from now() at time zone name) limit 1`)) as [{ zone: string; sunday: boolean }];
  await run(sql`update organizations set timezone = ${zone} where id = ${company.id}`);
  await run(sql`update projects set status = 'active' where id = ${company.project}`);
  const worker = randomUUID();
  await run(sql`insert into employees (id, organization_id, created_by, name, category, daily_wage_cents) values (${worker}, ${company.id}, 'user', 'Trabajador ficticio', 'Albañil', 50000)`);
  await run(sql`insert into employee_projects (id, organization_id, created_by, employee_id, project_id) values (${randomUUID()}, ${company.id}, 'user', ${worker}, ${company.project})`);
  await watchAll(db, [company.id]);
  if (sunday) return expect(await told(userId)).toEqual([]); // nobody is asked for it
  expect(await told(userId)).toMatchObject([{ title: 'Falta pasar lista', severity: 'critical', resolved: false }]);
  await run(sql`insert into attendance (id, organization_id, created_by, project_id, employee_id, work_date, day_fraction, daily_wage_cents) select gen_random_uuid(), ${company.id}, 'user', ${company.project}, ${worker}, (now() at time zone ${zone})::date, 1, 50000`);
  await watchAll(db, [company.id]);
  expect(await told(userId)).toMatchObject([{ resolved: true }]);
});

test('a person who fails does not leave the rest without notices', async () => {
  const people = [await signIn(company, 'admin'), await signIn(company, 'accountant')];
  await account(1);
  const broken = people[0]!.userId;
  const original = notifications.saveWatched;
  const spy = vi.spyOn(notifications, 'saveWatched').mockImplementation(async (tx, who, all) => { if (who.userId === broken) throw new Error('broken'); return original(tx, who, all); });
  await watchAll(db, [company.id]);
  spy.mockRestore();
  expect([(await told(broken)).length, (await told(people[1]!.userId)).length]).toEqual([0, 1]);
});
