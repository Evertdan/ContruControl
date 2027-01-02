import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { dueToErase } from '@/db/account';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { createCompany } from './fixtures';
import { madeCompanies } from './made-companies';

const [db, owner] = [createDatabase(process.env.INTEGRATION_DATABASE_URL!), createDatabase(process.env.INTEGRATION_DATABASE_ADMIN_URL!)];
beforeAll(() => applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!));
afterAll(() => Promise.all([db.$client.end(), owner.$client.end()]));

test('a test file never closes nor erases the companies of another one', async () => {
  const [mine, foreign] = [await createCompany(db), await createCompany(db)];
  madeCompanies.delete(foreign.id); // as if another file had made it
  await owner.execute(sql`update organizations set closure_requested_at = now() - interval '40 days', closure_requested_by = 'user' where id in (${mine.id}, ${foreign.id})`);
  expect(await dueToErase(db)).toEqual([mine.id]);
});
