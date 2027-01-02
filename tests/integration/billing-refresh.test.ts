import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { POST as CHECKOUT } from '@/app/api/settings/subscription/checkout/route';
import { POST as REFRESH } from '@/app/api/settings/subscription/refresh/route';
import { GET as PLAN } from '@/app/api/settings/subscription/route';
import type { Role } from '@/core/shared/permissions';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { billingProvider } from '@/lib/server/billing';
import type { FakeBilling } from '@/lib/server/billing/fake';
import { currentIdentity } from '@/lib/server/session';
import { hire, inDays, notify, startBilling } from './billing';
import { createCompany, signIn } from './fixtures';

vi.mock('@/lib/server/session', () => ({ currentIdentity: vi.fn(async () => null) }));
vi.mock('@/lib/server/billing', () => ({ billingProvider: vi.fn() }));

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
let company: Awaited<ReturnType<typeof createCompany>>;
let billing: FakeBilling;
beforeAll(async () => { await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!); vi.stubEnv('DATABASE_URL', url); });
beforeEach(async () => { billing = startBilling(); company = await createCompany(db); await as('admin'); });
afterAll(() => db.$client.end());

const as = async (role: Role) => vi.mocked(currentIdentity).mockResolvedValue(await signIn(company, role));
const read = async (answer: Response) => ({ status: answer.status, body: await answer.json() });
const request = (method: string, body?: object) => new Request('https://app.test/', { method, headers: { 'x-forwarded-for': '203.0.113.7' }, ...(body && { body: JSON.stringify(body) }) });
const plan = async () => (await PLAN(request('GET'))).json();
const refresh = async (body?: object) => read(await REFRESH(request('POST', body)));
async function checkout() {
  const { plans, first_charge_at } = await plan();
  return (await CHECKOUT(request('POST', { id: randomUUID(), plan: 'builder', total_cents: plans[1].total_cents, first_charge_at, accepts_charges: true }))).status;
}
const opened = () => [...billing.checkouts.values()];

test('a page that was paid gives its plan without waiting for the notice', async () => {
  await checkout();
  expect(await refresh()).toMatchObject({ status: 200, body: { status: 'trialing', is_hired: false } });
  billing.pay(opened()[0]!.id);
  expect((await plan()).is_hired).toBe(false);
  for (let time = 0; time < 2; time += 1) expect(await refresh()).toMatchObject({ status: 200, body: { plan: 'builder', status: 'active', is_hired: true } });
  const { rows } = await company.run((tx) => tx.execute(sql`select 1 from audit_log where entity_type = 'organization'`));
  expect(rows).toHaveLength(1);
});

test('what was owed and paid is known too', async () => {
  const id = await hire(db, billing, company);
  billing.change(id, { state: 'unpaid', failedAt: inDays(-1) });
  await notify(id);
  expect((await plan()).status).toBe('past_due');
  billing.change(id, { state: 'paid', failedAt: null });
  expect((await refresh()).body).toMatchObject({ status: 'active', grace_ends_at: null });
});

test('it only asks for what the company has saved, whatever the browser sends', async () => {
  const other = company;
  const theirs = await hire(db, billing, other);
  company = await createCompany(db);
  await as('admin');
  const asked = vi.fn(billing.read);
  const found = vi.fn(billing.findCheckout);
  vi.mocked(billingProvider).mockReturnValue({ ...billing, read: asked, findCheckout: found });
  expect((await refresh({ subscription_id: theirs, checkout_id: opened()[0]!.id, organization_id: other.id })).body).toMatchObject({ plan: 'trial', is_hired: false });
  expect([asked.mock.calls, found.mock.calls]).toEqual([[], []]);
  for (const role of ['manager', 'resident', 'accountant'] as const) { await as(role); expect((await refresh()).status).toBe(403); }
  vi.mocked(billingProvider).mockReturnValue(undefined);
  await as('admin');
  expect((await refresh()).status).toBe(409);
});

test('asking too much is refused, and does not stop who wants to pay', async () => {
  const answers: number[] = [];
  for (let time = 0; time < 21; time += 1) answers.push((await refresh()).status);
  expect(answers).toEqual([...Array.from({ length: 20 }, () => 200), 429]);
  expect(await checkout()).toBe(200);
});
