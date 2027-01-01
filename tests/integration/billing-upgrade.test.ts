import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { GET as PLAN } from '@/app/api/settings/subscription/route';
import { reconcilePlans } from '@/core/billing/application/stop-and-review';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import type { FakeBilling } from '@/lib/server/billing/fake';
import { currentIdentity } from '@/lib/server/session';
import { hire, inDays, notify, startBilling } from './billing';
import { createCompany, signIn } from './fixtures';

vi.mock('@/lib/server/session', () => ({ currentIdentity: vi.fn(async () => null) }));
vi.mock('@/db/organizations', async (original) => ({ ...(await original<object>()), organizationIds: async () => [company.id] }));
vi.mock('@/lib/server/billing', () => ({ billingProvider: vi.fn() }));

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
let company: Awaited<ReturnType<typeof createCompany>>;
let billing: FakeBilling;
let id: string;
beforeAll(async () => { await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!); vi.stubEnv('DATABASE_URL', url); });
beforeEach(async () => {
  billing = startBilling();
  company = await createCompany(db);
  vi.mocked(currentIdentity).mockResolvedValue(await signIn(company, 'admin'));
  id = await hire(db, billing, company);
  await notify(id);
});
afterAll(() => db.$client.end());

const run = async (query: ReturnType<typeof sql>) => (await company.run((tx) => tx.execute(query))).rows;
const plan = async () => (await PLAN(new Request('https://app.test/'))).json();
const charged = async () => (await run(sql`select total_cents::int as total from subscription_payments order by paid_at`)).map(({ total }) => total);
const order = () => ({ id: randomUUID(), plan: 'company', name: 'Empresa', totalCents: 347884, customerId: billing.subscriptions.get(id)!.customerId, dueCents: 104400, startsAt: inDays(0), endsAt: inDays(15) });

test('an upgrade that was paid is given though whoever asked for it did not finish, once', async () => {
  billing.fails.afterPaying = true;
  const one = order();
  await expect(billing.upgrade(id, one)).rejects.toThrow('down');
  expect(billing.subscriptions.get(id)).toMatchObject({ plan: 'builder', totalCents: 139084 });
  await Promise.all([notify(id), notify(id)]);
  expect(billing.subscriptions.get(id)).toMatchObject({ plan: 'company', totalCents: 347884, upgradeId: one.id });
  expect(await plan()).toMatchObject({ plan: 'company', status: 'active', hired_price: { total_cents: 347884 } });
  expect(await charged()).toEqual([139084, 104400]);
  // What came later is not undone by the same payment.
  billing.change(id, { plan: 'builder', totalCents: 139084 });
  await notify(id);
  expect(await plan()).toMatchObject({ plan: 'builder' });
});

test('without its notice, the daily review gives it and closes those that were left halfway', async () => {
  billing.fails.afterPaying = true;
  await expect(billing.upgrade(id, order())).rejects.toThrow('down');
  const drop = vi.spyOn(billing, 'dropUpgrades');
  await reconcilePlans(db);
  expect(await plan()).toMatchObject({ plan: 'company' });
  expect(drop.mock.calls).toEqual([[billing.subscriptions.get(id)!.customerId]]);
});

test('a plan that already ended is not given', async () => {
  billing.fails.afterPaying = true;
  await expect(billing.upgrade(id, order())).rejects.toThrow('down');
  await billing.cancel(id, 'now');
  await notify(id);
  expect([await plan(), await charged()]).toMatchObject([{ status: 'cancelled', is_hired: false }, [139084, 104400]]);
});
