import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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

// Starting the command takes up to 9 seconds while the other files run.
test('migrations run on an empty database and can be repeated', { timeout: 60_000 }, async () => {
  migrate();
  migrate();
  expect(await query(adminUrl, "select to_regclass('drizzle.__drizzle_migrations') is not null as ok")).toEqual([{ ok: true }]);
});
test('migrations read .env.local, as .env.example tells developers', () => {
  const dir = mkdtempSync(join(tmpdir(), 'env-'));
  try {
    cpSync('package.json', join(dir, 'package.json'));
    symlinkSync(join(process.cwd(), 'db'), join(dir, 'db'));
    writeFileSync(join(dir, '.env.local'), `DATABASE_ADMIN_URL=${adminUrl}\n`);
    const env = { ...process.env };
    delete env.DATABASE_ADMIN_URL;
    expect(execFileSync('npm', ['run', 'db:migrate'], { cwd: dir, env, encoding: 'utf8', stdio: 'pipe' })).toContain('Migraciones aplicadas.');
  } finally {
    rmSync(dir, { recursive: true });
  }
});
test('the app role cannot bypass row security or create tables', async () => {
  expect(await query(appUrl, 'select current_user::text as name, rolsuper, rolbypassrls from pg_roles where rolname = current_user')).toEqual([
    { name: 'cc_app', rolsuper: false, rolbypassrls: false },
  ]);
  await expect(query(appUrl, 'create table x (id int)')).rejects.toThrow(/permission denied/);
});
