import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { expireAllQuotes } from '@/core/quotes/application/expire';
import { expireEveryHour } from '@/core/tasks/application/start-tasks';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { organizationIds } from '@/db/organizations';
import { createCompany } from './fixtures';

vi.mock('@/db/organizations', async (original) => {
  const real = await original<typeof import('@/db/organizations')>();
  return { ...real, organizationIds: vi.fn(real.organizationIds) };
});
/** The other files leave hundreds of companies in this database, and walking them all takes too long. */
const onlyThese = (...companies: Company[]) => vi.mocked(organizationIds).mockResolvedValue(companies.map(({ id }) => id));

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  vi.stubEnv('DATABASE_URL', url);
});
afterAll(() => db.$client.end());

type Company = Awaited<ReturnType<typeof createCompany>>;
const today = (company: Company) => sql`(select (now() at time zone timezone)::date from organizations where id = ${company.id})`;
async function add(company: Company, status: string, days: number) {
  const id = randomUUID();
  await company.run((tx) => tx.execute(sql`
    insert into quotes (id, organization_id, created_by, folio, client_id, project_name, tax_rate, status, expires_on)
    select ${id}, ${company.id}, 'user', ${id}, id, 'Casa', 0.16, ${status}, ${today(company)} + ${days}::int from clients limit 1`));
  return id;
}
const statusOf = async (company: Company, id: string) => (await company.run((tx) => tx.execute(sql`select status from quotes where id = ${id}`))).rows[0]!.status;

test('only a sent quote whose last day ended expires, once, in every company', async () => {
  const [one, two] = [await createCompany(db), await createCompany(db)];
  const cases = [['sent', -1, 'expired'], ['sent', 0, 'sent'], ['draft', -1, 'draft'], ['accepted', -1, 'accepted'], ['rejected', -1, 'rejected'], ['cancelled', -1, 'cancelled']] as const;
  const ids = await Promise.all(cases.map(([status, days]) => add(one, status, days)));
  const other = await add(two, 'sent', -1);
  expect(await organizationIds(db)).toEqual(expect.arrayContaining([one.id, two.id]));
  onlyThese(one, two);
  await expireAllQuotes(db);
  await expireAllQuotes(db);
  expect(await Promise.all(ids.map((id) => statusOf(one, id)))).toEqual(cases.map(([, , expected]) => expected));
  expect(await statusOf(two, other)).toBe('expired');
  const { rows } = await one.run((tx) => tx.execute(sql`select entity_id, created_by, summary, changes from audit_log`));
  expect(rows).toEqual([{ entity_id: ids[0], created_by: 'system', summary: `Venció la cotización ${ids[0]}.`, changes: { status: { from: 'sent', to: 'expired' } } }]);
});

test('the day ends where the company is', async () => {
  // Kiritimati and Pago Pago are 25 hours apart: their calendars never show the same day.
  const [ahead, behind] = [await createCompany(db), await createCompany(db)];
  await db.execute(sql`update organizations set timezone = 'Pacific/Kiritimati' where id = ${ahead.id}`);
  await db.execute(sql`update organizations set timezone = 'Pacific/Pago_Pago' where id = ${behind.id}`);
  onlyThese(ahead, behind);
  const [there, here] = [await add(ahead, 'sent', 0), await add(behind, 'sent', 0)];
  const day = (await behind.run((tx) => tx.execute(sql`select expires_on::text as day from quotes where id = ${here}`))).rows[0]!.day;
  await ahead.run((tx) => tx.execute(sql`update quotes set expires_on = ${day} where id = ${there}`));
  await expireAllQuotes(db);
  expect([await statusOf(ahead, there), await statusOf(behind, here)]).toEqual(['expired', 'sent']);
});

test('a quote that somebody is answering waits, and the server looks again each hour', async () => {
  const company = await createCompany(db);
  onlyThese(company);
  const id = await add(company, 'sent', -1);
  let every = () => {};
  const timer = vi.spyOn(globalThis, 'setInterval').mockImplementation(((work: () => void) => { every = work; return { unref() {} }; }) as never);
  await company.run(async (tx) => {
    await tx.execute(sql`select 1 from quotes where id = ${id} for update`);
    await expireEveryHour();
  });
  expect(timer).toHaveBeenCalledWith(expect.any(Function), 3_600_000);
  timer.mockRestore();
  expect(await statusOf(company, id)).toBe('sent');
  every();
  await vi.waitFor(async () => expect(await statusOf(company, id)).toBe('expired'), { timeout: 10_000 });
});

test('a company that fails does not stop the others', async () => {
  // They run in the order of their ids: the first one fails.
  const companies = [await createCompany(db), await createCompany(db)].sort((a, b) => (a.id < b.id ? -1 : 1));
  onlyThese(...companies);
  const ids = await Promise.all(companies.map((company) => add(company, 'sent', -1)));
  const zone = (name: string) => db.execute(sql`update organizations set timezone = ${name} where id = ${companies[0]!.id}`);
  await zone('Marte/Base');
  await expireAllQuotes(db);
  await zone('America/Mexico_City');
  expect(await Promise.all(companies.map((company, i) => statusOf(company, ids[i]!)))).toEqual(['sent', 'expired']);
});
