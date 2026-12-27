import { randomUUID } from 'node:crypto';
import { setTimeout } from 'node:timers/promises';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { createCompany, reason } from './fixtures';

const app = createDatabase(process.env.INTEGRATION_DATABASE_URL!);
let company: Awaited<ReturnType<typeof createCompany>>;
const entry = (log: string) =>
  sql`insert into daily_log_entries (id, organization_id, created_by, daily_log_id, kind, description) values (${randomUUID()}, ${company.id}, 'user', ${log}, 'activity', 'Colado')`;
const close = (log: string) => sql`update daily_logs set status = 'closed', closed_at = now(), closed_by = 'user' where id = ${log}`;
const createLog = async (date: string) => {
  const id = randomUUID();
  await company.run((tx) => tx.execute(sql`insert into daily_logs (id, organization_id, created_by, project_id, log_date, weather) values (${id}, ${company.id}, 'user', ${company.project}, ${date}, 'sunny')`));
  return id;
};

beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  company = await createCompany(app);
});
afterAll(() => app.$client.end());

test('a closed daily log and its entries cannot change', async () => {
  const [log, open] = [await createLog('2026-01-05'), await createLog('2026-01-06')];
  await company.run(async (tx) => {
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
  for (const change of changes) expect(await reason(company.run((tx) => tx.execute(change)))).toBe('DAILY_LOG_CLOSED');
});

test('an entry that arrives while the log is being closed is rejected', async () => {
  const log = await createLog('2026-01-07');
  let late: Promise<string> | undefined;
  await company.run(async (tx) => {
    await tx.execute(close(log));
    late = reason(company.run((other) => other.execute(entry(log))));
    // Without the lock the entry would be saved during this pause.
    await Promise.race([late, setTimeout(300)]);
  });
  expect(await late).toBe('DAILY_LOG_CLOSED');
});
