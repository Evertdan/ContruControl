import { readFileSync } from 'node:fs';
import pg from 'pg';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { applyMigrations } from '@/db/apply-migrations';

const admin = new pg.Client(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  await admin.connect();
});
afterAll(() => admin.end());

const guide = readFileSync('docs/03-modelo-de-datos.md', 'utf8').match(/```sql\n(CREATE TABLE organizations[^]*?)```/)![1]!;

// Everything that defines a table: columns, constraints, indexes, triggers, functions and row security.
const describe = (schema: string) => `
  with t as (select c.oid, c.relname, c.relkind, c.reloptions, c.relrowsecurity, c.relforcerowsecurity from pg_class c
             where c.relnamespace = '${schema}'::regnamespace and c.relkind in ('r', 'v'))
  select relname as table, line from (
    select relname, format('column %s %s %s identity %s default %s', attname, format_type(atttypid, atttypmod),
      case when attnotnull then 'not null' end, attidentity, pg_get_expr(adbin, adrelid)) as line
      from t join pg_attribute a on attrelid = t.oid and attnum > 0 and not attisdropped
      left join pg_attrdef d on adrelid = t.oid and adnum = attnum
    union all select t.relname, 'constraint ' || pg_get_constraintdef(k.oid) from t join pg_constraint k on conrelid = t.oid
    union all select relname, 'index ' || replace(pg_get_indexdef(indexrelid), '${schema}.', '') from t join pg_index on indrelid = t.oid
    union all select relname, 'trigger ' || replace(pg_get_triggerdef(g.oid), '${schema}.', '') || ' ' || tgenabled::text from t join pg_trigger g on tgrelid = t.oid and not tgisinternal
    union all select relname, format('policy %s %s %s using %s check %s permissive %s', polname, polcmd, polroles::text,
      pg_get_expr(polqual, polrelid), pg_get_expr(polwithcheck, polrelid), polpermissive) from t join pg_policy on polrelid = t.oid
    union all select proname, 'function ' || replace(replace(pg_get_functiondef(p.oid), '${schema}.', ''), '''${schema}''::regnamespace', '') from pg_proc p
      where pronamespace = '${schema}'::regnamespace and prokind = 'f'
    union all select relname, 'view ' || pg_get_viewdef(t.oid) || reloptions::text from t where relkind = 'v'
    union all select relname, format('row security %s forced %s', relrowsecurity, relforcerowsecurity) from t
  ) x order by 1, 2`;

async function read(schema: string, sql = '') {
  await admin.query('begin');
  try {
    await admin.query(`create schema if not exists guide; set local search_path = ${schema}`);
    await admin.query(sql);
    const { rows } = await admin.query<{ table: string; line: string }>(describe(schema));
    return rows;
  } finally {
    await admin.query('rollback');
  }
}
const group = (rows: { table: string; line: string }[]) => {
  const tables: Record<string, string[]> = {};
  for (const { table, line } of rows) (tables[table] ??= []).push(line);
  return tables;
};

test('the migrated tables match guide 03', async () => {
  const expected = group(await read('guide', guide.replaceAll("'public'", "'guide'")));
  expect(Object.keys(expected).length).toBeGreaterThan(60);
  expect(group(await read('public'))).toEqual(expected);
});

const unprotected = `select c.relname from pg_class c join pg_attribute a on a.attrelid = c.oid and a.attname = 'organization_id'
  where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
  and not (c.relrowsecurity and c.relforcerowsecurity and exists (select 1 from pg_policy where polrelid = c.oid))`;

test('every table with a company has row security, and a new one without it is detected', async () => {
  expect((await admin.query(unprotected)).rows).toEqual([]);
  await admin.query('begin');
  await admin.query('create table forgotten (organization_id uuid)');
  const { rows } = await admin.query(unprotected);
  await admin.query('rollback');
  expect(rows).toEqual([{ relname: 'forgotten' }]);
});

test('who is asking is read once in each query, and not once in each row, also in the tables to come', async () => {
  const perRow = `select c.relname, polname from pg_policy join pg_class c on c.oid = polrelid where pg_get_expr(polqual, polrelid) !~ '= \\( SELECT .*current_setting'`;
  expect((await admin.query(perRow)).rows).toEqual([]);
  await admin.query('begin');
  try {
    await admin.query('create table newer (id uuid, organization_id uuid, updated_at timestamptz, version integer)');
    await admin.query('call maintenance.apply_common_rules()');
    expect((await admin.query("select polname from pg_policy where polrelid = 'newer'::regclass")).rows).toEqual([{ polname: 'tenant' }]);
    expect((await admin.query(perRow)).rows).toEqual([]);
  } finally {
    await admin.query('rollback');
  }
});

test('every protection against deleting lets a closed company be erased', async () => {
  // Two act on purpose while it is erased: one keeps the billing records apart, the other stops if the plan is still charged.
  const { rows } = await admin.query(`select tgrelid::regclass::text, tgname from pg_trigger where not tgisinternal and tgname not in ('keep_billing', 'alive_plan') and tgtype & 8 = 8 and tgrelid in (select oid from pg_class where relnamespace = 'public'::regnamespace) and pg_get_triggerdef(oid) not like '%WHEN ((NOT is_erasing()))%'`);
  expect(rows).toEqual([]);
});

test('no amount can be negative, except roundings, adjustments and cost reversals', async () => {
  const { rows } = await admin.query(`select c.relname || '.' || attname as amount from pg_class c join pg_attribute a on attrelid = c.oid
    where relnamespace = 'public'::regnamespace and relkind = 'r' and attname like '%\\_cents' and attname not in ('rounding_cents', 'adjustment_cents') and relname <> 'cost_entries'
    and not exists (select 1 from pg_constraint where conrelid = c.oid and contype = 'c' and pg_get_constraintdef(oid) ~ ('\\m' || attname || ' >=? \\(?0')) order by 1`);
  expect(rows).toEqual([]);
});
