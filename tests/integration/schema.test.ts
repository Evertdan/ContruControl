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
  with t as (select c.oid, c.relname, c.relrowsecurity, c.relforcerowsecurity from pg_class c
             where c.relnamespace = '${schema}'::regnamespace and c.relkind in ('r', 'v'))
  select relname as table, line, needs from (
    select relname, format('column %s %s %s identity %s default %s', attname, format_type(atttypid, atttypmod),
      case when attnotnull then 'not null' end, attidentity, pg_get_expr(adbin, adrelid)) as line, null as needs
      from t join pg_attribute a on attrelid = t.oid and attnum > 0 and not attisdropped
      left join pg_attrdef d on adrelid = t.oid and adnum = attnum
    union all select t.relname, 'constraint ' || pg_get_constraintdef(k.oid), f.relname from t join pg_constraint k on conrelid = t.oid
      left join pg_class f on f.oid = confrelid
    union all select relname, 'index ' || replace(pg_get_indexdef(indexrelid), '${schema}.', ''), null from t join pg_index on indrelid = t.oid
    union all select relname, 'trigger ' || replace(pg_get_triggerdef(g.oid), '${schema}.', '') || ' ' || tgenabled::text, null from t join pg_trigger g on tgrelid = t.oid and not tgisinternal
    union all select relname, format('policy %s %s %s using %s check %s permissive %s', polname, polcmd, polroles::text,
      pg_get_expr(polqual, polrelid), pg_get_expr(polwithcheck, polrelid), polpermissive), null from t join pg_policy on polrelid = t.oid
    union all select proname, 'function ' || replace(pg_get_functiondef(p.oid), '${schema}.', ''), null from pg_proc p
      where pronamespace = '${schema}'::regnamespace and prokind = 'f'
    union all select relname, format('row security %s forced %s', relrowsecurity, relforcerowsecurity), null from t
  ) x order by 1, 2`;

async function read(schema: string, sql = '') {
  await admin.query('begin');
  try {
    await admin.query(`create schema if not exists guide; set local search_path = ${schema}`);
    await admin.query(sql);
    const { rows } = await admin.query<{ table: string; line: string; needs: string | null }>(describe(schema));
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
  const migrated = await read('public');
  const names = new Set(migrated.map((row) => row.table));
  expect(names.size).toBeGreaterThan(0);
  const expected = await read('guide', guide.replaceAll("'public'", "'guide'"));
  // Tables of the next pull requests are still missing, and so are the references to them.
  expect(group(migrated)).toEqual(group(expected.filter((row) => names.has(row.table) && (!row.needs || names.has(row.needs)))));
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
