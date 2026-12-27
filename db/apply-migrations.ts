import { join } from 'node:path';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';

/** Two deployments at once would create the same tables twice: the lock makes the second one wait. */
export async function applyMigrations(url: string, migrationsFolder = join(import.meta.dirname, 'migrations')) {
  const client = new pg.Client(url);
  await client.connect();
  try {
    await client.query("select pg_advisory_lock(hashtext('contrucontrol-migrations'))");
    await migrate(drizzle(client), { migrationsFolder });
  } finally {
    await client.end();
  }
}
