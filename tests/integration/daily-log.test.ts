import { randomUUID } from 'node:crypto';
import { setTimeout } from 'node:timers/promises';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { withOrganization, type Transaction } from '@/db/tenant';

const app = createDatabase(process.env.INTEGRATION_DATABASE_URL!);
const [org, client, project] = [randomUUID(), randomUUID(), randomUUID()];
const run = <T>(work: (tx: Transaction) => Promise<T>) => withOrganization(app, org, work);
const reason = (query: Promise<unknown>) => query.then(() => 'none', (error) => error.cause?.message);
const entry = (log: string) =>
  sql`insert into daily_log_entries (id, organization_id, created_by, daily_log_id, kind, description) values (${randomUUID()}, ${org}, 'user', ${log}, 'activity', 'Colado')`;
const close = (log: string) => sql`update daily_logs set status = 'closed', closed_at = now(), closed_by = 'user' where id = ${log}`;
const createLog = async (date: string) => {
  const id = randomUUID();
  await run((tx) => tx.execute(sql`insert into daily_logs (id, organization_id, created_by, project_id, log_date, weather) values (${id}, ${org}, 'user', ${project}, ${date}, 'sunny')`));
  return id;
};

beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  await app.execute(sql`insert into organizations (id, clerk_org_id, name) values (${org}, ${org}, 'Constructora ficticia')`);
  await run(async (tx) => {
    await tx.execute(sql`insert into clients (id, organization_id, created_by, name, contact_name, phone) values (${client}, ${org}, 'user', 'Cliente ficticio', 'Contacto', '5500000000')`);
    await tx.execute(sql`insert into projects (id, organization_id, created_by, client_id, name, location, contract_cents, tax_rate, start_date, execution_days) values (${project}, ${org}, 'user', ${client}, 'Casa de prueba', 'Puebla', 100, 0.16, '2026-01-05', 30)`);
  });
});
afterAll(() => app.$client.end());

test('a closed daily log and its entries cannot change', async () => {
  const [log, open] = [await createLog('2026-01-05'), await createLog('2026-01-06')];
  await run(async (tx) => {
    await tx.execute(entry(log));
    await tx.execute(close(log));
  });
  const changes = [
    entry(log),
    sql`update daily_log_entries set description = 'Otro' where daily_log_id = ${log}`,
    sql`update daily_log_entries set daily_log_id = ${open} where daily_log_id = ${log}`,
    sql`delete from daily_log_entries where daily_log_id = ${log}`,
    sql`update daily_logs set weather = 'rainy' where id = ${log}`,
    sql`delete from daily_logs where id = ${log}`,
  ];
  for (const change of changes) expect(await reason(run((tx) => tx.execute(change)))).toBe('DAILY_LOG_CLOSED');
});

test('an entry that arrives while the log is being closed is rejected', async () => {
  const log = await createLog('2026-01-07');
  let late: Promise<string> | undefined;
  await run(async (tx) => {
    await tx.execute(close(log));
    late = reason(run((other) => other.execute(entry(log))));
    // Without the lock the entry would be saved during this pause.
    await Promise.race([late, setTimeout(300)]);
  });
  expect(await late).toBe('DAILY_LOG_CLOSED');
});
