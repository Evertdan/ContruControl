import { randomUUID } from 'node:crypto';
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
    const upTo = async (count: number) => {
      writeFileSync(file, JSON.stringify({ ...journal, entries: journal.entries.slice(0, count) }));
      await applyMigrations(url, dir);
    };
    // Before the stays of 0010, nobody ended the ones of whoever left the company.
    await upTo(10);
    await client.connect();

    await client.query("insert into organizations (id, clerk_org_id, name) values ($1, 'org_1', 'Constructora ficticia')", [org]);
    await client.query("select set_config('app.organization_id', $1, false)", [org]);
    await client.query("insert into team_members (id, organization_id, created_by, email, role) values ($1, $1, 'user', 'admin@example.com', 'admin')", [org]);

    const [client1, project, worker] = [randomUUID(), randomUUID(), randomUUID()];
    await client.query("insert into clients (id, organization_id, created_by, name, contact_name, phone) values ($2, $1, 'user', 'Cliente', 'Contacto', '5500000000')", [org, client1]);
    await client.query("insert into projects (id, organization_id, created_by, client_id, name, location, contract_cents, tax_rate, start_date, execution_days) values ($3, $1, 'user', $2, 'Casa', 'Puebla', 100, 0.16, '2026-01-05', 30)", [org, client1, project]);
    await client.query("insert into employees (id, organization_id, created_by, name, kind, category, daily_wage_cents, status, terminated_on) values ($2, $1, 'user', 'José', 'site', 'Albañil', 40000, 'terminated', '2026-01-10')", [org, worker]);
    await client.query("insert into employee_projects (id, organization_id, created_by, employee_id, project_id) values ($2, $1, 'user', $2, $3)", [org, worker, project]);

    await upTo(journal.entries.length - 1);
    expect(await applied()).toBe(journal.entries.length - 1);
    await applyMigrations(url);
    expect(await applied()).toBe(journal.entries.length);
    // A project of before also is a place to deliver, and once.
    expect((await client.query('select name, kind, project_id from inventory_locations')).rows).toEqual([{ name: 'Casa', kind: 'project', project_id: project }]);
    // The 10 was his last day, until midnight in Mexico City.
    expect((await client.query('select removed_at from employee_projects')).rows).toEqual([{ removed_at: new Date('2026-01-11T05:59:59Z') }]);
    expect((await client.query("select count(*)::int as n from pg_class where relname in ('employees', 'employee_projects', 'projects', 'inventory_locations') and relforcerowsecurity")).rows).toEqual([{ n: 4 }]);
    expect((await client.query('select email from team_members')).rows).toEqual([{ email: 'admin@example.com' }]);
  } finally {
    await client.end();
    rmSync(dir, { recursive: true });
  }
});
