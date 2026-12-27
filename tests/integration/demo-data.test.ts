import { spawnSync } from 'node:child_process';
import { sql } from 'drizzle-orm';
import { beforeAll, expect, test } from 'vitest';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { demoToken, loadDemoData } from '@/db/demo-data';
import { withOrganization } from '@/db/tenant';
import { readShareToken } from '@/lib/server/share-token';

const url = process.env.INTEGRATION_DATABASE_URL!;
const seed = (demo?: string) => spawnSync('node', ['db/seed.ts'], { env: { ...process.env, DATABASE_URL: url, DEMO_DATA: demo }, encoding: 'utf8' });

beforeAll(() => applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!));

// Starting the command takes up to 9 seconds while the other files run.
test('the fictional quote loads once and its link opens it', { timeout: 60_000 }, async () => {
  const { organizationId, hash } = readShareToken(demoToken)!;
  const db = createDatabase(url);
  expect([seed().status, seed('yes').status]).toEqual([1, 0]);
  // Months later, the link has ended and somebody revoked it.
  await withOrganization(db, organizationId, async (tx) => {
    await tx.execute(sql`update quote_share_links set expires_at = now() - interval '1 day', revoked_at = now()`);
    await tx.execute(sql`update quotes set expires_on = current_date - 1`);
  });
  await loadDemoData(url);
  const { rows } = await withOrganization(db, organizationId, (tx) => tx.execute(sql`
    select q.folio, q.items_cents::int as items_cents, (select sum(total_cents)::int from quote_items where quote_id = q.id) as lines_cents,
      (select sum(unit_cost_cents * quantity)::int from quote_items where quote_id = q.id) = q.cost_cents as same_cost
    from quote_share_links l join quotes q on q.id = l.quote_id where l.token_hash = ${hash} and l.expires_at > now() and l.revoked_at is null and q.expires_on > current_date`));
  expect(rows).toEqual([{ folio: 'COT-2026-0025', items_cents: 53_125_000, lines_cents: 53_125_000, same_cost: true }]);
  await db.$client.end();
});
