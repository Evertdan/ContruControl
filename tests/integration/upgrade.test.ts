import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import pg from 'pg';
import { expect, test } from 'vitest';
import { applyMigrations } from '@/db/apply-migrations';

const url = process.env.INTEGRATION_DATABASE_PREVIOUS_URL!;
const org = '00000000-0000-4000-8000-000000000001';

test('the newest migration runs on the previous version and keeps its data', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'migrations-'));
  const client = new pg.Client(url);
  try {
    cpSync('db/migrations', dir, { recursive: true });
    const file = join(dir, 'meta/_journal.json');
    const journal = JSON.parse(readFileSync(file, 'utf8'));
    const applied = async () => (await client.query('select count(*)::int as n from drizzle.__drizzle_migrations')).rows[0].n;
    writeFileSync(file, JSON.stringify({ ...journal, entries: journal.entries.slice(0, -1) }));
    await applyMigrations(url, dir);
    await client.connect();
    expect(await applied()).toBe(journal.entries.length - 1);

    await client.query("insert into organizations (id, clerk_org_id, name) values ($1, 'org_1', 'Constructora ficticia')", [org]);
    await client.query("select set_config('app.organization_id', $1, false)", [org]);
    await client.query("insert into team_members (id, organization_id, created_by, email, role) values ($1, $1, 'user', 'admin@example.com', 'admin')", [org]);

    await applyMigrations(url);
    expect(await applied()).toBe(journal.entries.length);
    expect((await client.query('select email from team_members')).rows).toEqual([{ email: 'admin@example.com' }]);
  } finally {
    await client.end();
    rmSync(dir, { recursive: true });
  }
});
