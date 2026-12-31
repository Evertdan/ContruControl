import { randomUUID } from 'node:crypto';
import { sql, type SQL } from 'drizzle-orm';
import { afterAll, beforeAll, expect, test } from 'vitest';
import type { LaborRules } from '@/core/people/domain/labor';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { readLaborRules } from '@/db/labor';
import { withOrganization } from '@/db/tenant';

const app = createDatabase(process.env.INTEGRATION_DATABASE_URL!);
const owner = createDatabase(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
const [company, worker] = [randomUUID(), randomUUID()];
/** PostgreSQL error code of a query that must fail. */
const code = (query: Promise<unknown>) => query.then(() => 'none', (error) => error.cause?.code);
const inCompany = (query: SQL) => withOrganization(app, company, (tx) => tx.execute(query));

beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  await app.execute(sql`insert into organizations (id, name) values (${company}, 'Constructora ficticia')`);
  await inCompany(sql`insert into employees (id, organization_id, created_by, name, category, daily_wage_cents) values (${worker}, ${company}, 'user', 'José', 'Oficial albañil', 48000)`);
});
afterAll(() => Promise.all([app.$client.end(), owner.$client.end()]));

const wages2027 = { minimum_cents: { general: 348_12, border: 462_91 }, trade_minimum_cents: { mason: 401_60 }, wages_from: '2027-01-01' };

test('each year has its hours, and the years without published wages say that they use the ones of 2027', async () => {
  const rules: LaborRules[] = await readLaborRules(app);
  expect(rules).toEqual([
    { starts_on: '2027-01-01', week_hours: 46, double_hours: 9, triple_hours: 4, ...wages2027 },
    { starts_on: '2028-01-01', week_hours: 44, double_hours: 10, triple_hours: 4, ...wages2027 },
    { starts_on: '2029-01-01', week_hours: 42, double_hours: 11, triple_hours: 4, ...wages2027 },
    { starts_on: '2030-01-01', week_hours: 40, double_hours: 12, triple_hours: 4, ...wages2027 },
  ]);
  const { rows } = await app.execute(sql`select starts_on::text as day from labor_rules where general_minimum_cents is not null`);
  expect(rows).toEqual([{ day: '2027-01-01' }]);
});

test('new wages count from their year on, and not before', async () => {
  const undo = new Error('undo');
  await owner.transaction(async (tx) => {
    await tx.execute(sql`update labor_rules set general_minimum_cents = 40000, border_minimum_cents = 50000 where starts_on = '2029-01-01'`);
    await tx.execute(sql`insert into labor_trade_minimums values ('2029-01-01', 'mason', 45000), ('2029-01-01', 'smith', 46000)`);
    const wages = (await readLaborRules(tx)).map((one) => [one.wages_from, one.minimum_cents.general, one.minimum_cents.border, one.trade_minimum_cents]);
    const [old, newer] = [['2027-01-01', 348_12, 462_91, { mason: 401_60 }], ['2029-01-01', 400_00, 500_00, { mason: 450_00, smith: 460_00 }]];
    expect(wages).toEqual([old, old, newer, newer]);
    throw undo;
  }).catch((error) => { if (error !== undo) throw error; });
});

test('the app reads the rules and cannot change them', async () => {
  for (const query of [
    sql`insert into labor_rules (starts_on, week_hours, double_hours, triple_hours) values ('2031-01-01', 40, 12, 4)`,
    sql`update labor_rules set week_hours = 48`, sql`delete from labor_rules`, sql`truncate labor_rules cascade`,
    sql`insert into labor_trade_minimums values ('2027-01-01', 'smith', 1)`, sql`update labor_trade_minimums set minimum_cents = 1`, sql`delete from labor_trade_minimums`,
  ]) expect(await code(inCompany(query))).toBe('42501');
  expect(await inCompany(sql`select count(*)::int as n from labor_rules`)).toMatchObject({ rows: [{ n: 4 }] });
});

test('a year has valid hours, and its two general wages or none', async () => {
  const add = (table: string, values: SQL) => code(owner.transaction(async (tx) => {
    await tx.execute(sql`insert into ${sql.identifier(table)} values (${values})`);
    throw Object.assign(new Error(), { cause: { code: 'valid' } });
  }));
  for (const valid of [sql`40, 12, 4`, sql`40, 12, 4, 1, 1`]) expect(await add('labor_rules', sql`'2031-01-01', ${valid}`)).toBe('valid');
  for (const wrong of [sql`0, 12, 4`, sql`169, 12, 4`, sql`40, -1, 4`, sql`40, 12, -1`, sql`40, 12, 4, 1`, sql`40, 12, 4, null, 1`, sql`40, 12, 4, 0, 1`, sql`40, 12, 4, 1, 0`])
    expect(await add('labor_rules', sql`'2031-01-01', ${wrong}`)).toBe('23514');
  expect(await add('labor_trade_minimums', sql`'2027-01-01', 'smith', 1`)).toBe('valid');
  for (const wrong of [sql`'smith', 0`, sql`' ', 1`]) expect(await add('labor_trade_minimums', sql`'2027-01-01', ${wrong}`)).toBe('23514');
});

test('a company starts with the usual week, in the general zone, and without an answer about the rest', async () => {
  const { rows } = await inCompany(sql`
    select array[monday_hours, tuesday_hours, wednesday_hours, thursday_hours, friday_hours, saturday_hours, sunday_hours]::float8[] as week, wage_includes_rest, wage_zone from organizations where id = ${company}`);
  expect(rows).toEqual([{ week: [8, 8, 8, 8, 8, 6, 0], wage_includes_rest: null, wage_zone: 'general' }]);
  expect((await inCompany(sql`select wage_includes_rest, trade from employees`)).rows).toEqual([{ wage_includes_rest: null, trade: null }]);
});

test('the hours of a day, the zone and the trade have valid values', async () => {
  const set = (values: SQL) => code(inCompany(sql`update organizations set ${values} where id = ${company}`));
  for (const day of ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday']) {
    const column = sql.identifier(`${day}_hours`);
    expect([await set(sql`${column} = 7.5`), await set(sql`${column} = -1`), await set(sql`${column} = 24.5`)]).toEqual(['none', '23514', '23514']);
  }
  expect([await set(sql`wage_zone = 'border', wage_includes_rest = true`), await set(sql`wage_zone = 'north'`)]).toEqual(['none', '23514']);
  const hire = (values: SQL) => code(inCompany(sql`update employees set ${values} where id = ${worker}`));
  expect([await hire(sql`trade = 'mason', wage_includes_rest = false`), await hire(sql`trade = ' '`)]).toEqual(['none', '23514']);
});
