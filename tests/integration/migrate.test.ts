import { execFileSync } from 'node:child_process';
import pg from 'pg';
import { expect, test } from 'vitest';

const adminUrl = process.env.INTEGRATION_DATABASE_ADMIN_URL!;
const appUrl = process.env.INTEGRATION_DATABASE_URL!;
const migrate = () => execFileSync('npm', ['run', 'db:migrate'], { env: { ...process.env, DATABASE_ADMIN_URL: adminUrl }, encoding: 'utf8' });

async function query(url: string, sql: string) {
  const client = new pg.Client(url);
  await client.connect();
  try {
    return (await client.query(sql)).rows;
  } finally {
    await client.end();
  }
}

test('migrations run on an empty database and can be repeated', async () => {
  migrate();
  migrate();
  expect(await query(adminUrl, "select to_regclass('drizzle.__drizzle_migrations') is not null as ok")).toEqual([{ ok: true }]);
});
test('the app role cannot bypass row security or create tables', async () => {
  expect(await query(appUrl, 'select current_user::text as name, rolsuper, rolbypassrls from pg_roles where rolname = current_user')).toEqual([
    { name: 'cc_app', rolsuper: false, rolbypassrls: false },
  ]);
  await expect(query(appUrl, 'create table x (id int)')).rejects.toThrow(/permission denied/);
});
