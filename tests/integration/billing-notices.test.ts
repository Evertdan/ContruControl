import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { GET as PLAN } from '@/app/api/settings/subscription/route';
import { POST as NOTICE } from '@/app/api/webhooks/billing/route';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { billingProvider } from '@/lib/server/billing';
import type { FakeBilling } from '@/lib/server/billing/fake';
import { signNotice } from '@/lib/server/billing/signature';
import { currentIdentity } from '@/lib/server/session';
import { hire, inDays, notify, second, startBilling } from './billing';
import { createCompany, reason, signIn } from './fixtures';

vi.mock('@/lib/server/session', () => ({ currentIdentity: vi.fn(async () => null) }));
vi.mock('@/lib/server/billing', () => ({ billingProvider: vi.fn() }));

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
let company: Awaited<ReturnType<typeof createCompany>>;
let billing: FakeBilling;
beforeAll(async () => { await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!); vi.stubEnv('DATABASE_URL', url); });
beforeEach(async () => {
  billing = startBilling();
  company = await createCompany(db);
  vi.mocked(currentIdentity).mockResolvedValue(await signIn(company, 'admin'));
});
afterAll(() => db.$client.end());

const run = async (query: ReturnType<typeof sql>, where = company) => (await where.run((tx) => tx.execute(query))).rows;
const plan = async () => (await PLAN(new Request('https://app.test/'))).json();
const row = async (where = company) => (await run(sql`select plan, status, provider_subscription_id as id, current_period_ends_at as ends, grace_ends_at as grace from subscriptions`, where))[0];
const seen = async (id: string) => (await db.execute(sql`select 1 from webhook_events where event_id = ${id}`)).rows.length;

test('a payment activates the plan with the dates of the provider, and it is listed once', async () => {
  const id = await hire(db, billing, company);
  expect(await notify(id)).toBe(200);
  expect(await plan()).toMatchObject({ plan: 'builder', status: 'active', current_period_ends_at: second(billing.subscriptions.get(id)!.endsAt), grace_ends_at: null, read_only_since: null });
  expect(await notify(id)).toBe(200);
  expect(await run(sql`select subtotal_cents::int as subtotal, tax_cents::int as tax, total_cents::int as total from subscription_payments`)).toEqual([{ subtotal: 119900, tax: 19184, total: 139084 }]);
  expect(await run(sql`select summary, created_by from audit_log where entity_type = 'organization'`)).toEqual([{ summary: 'El plan Constructora quedó activo.', created_by: 'system' }]);
  expect(await reason(run(sql`delete from subscription_payments`))).not.toBe('none');
});

test('a false notice changes nothing', async () => {
  const id = await hire(db, billing, company);
  const before = await row();
  const body = JSON.stringify({ id: 'evt_1', data: { object: { object: 'subscription', id } } });
  const send = async (signature?: string) => (await NOTICE(new Request('https://app.test/', { method: 'POST', body, headers: signature === undefined ? {} : { 'stripe-signature': signature } }))).status;
  const good = signNotice(body, 'whsec_prueba', new Date());
  expect([await send(), await send(''), await send(signNotice(body, 'whsec_otro', new Date())), await send(signNotice(`${body} `, 'whsec_prueba', new Date())), await send(signNotice(body, 'whsec_prueba', new Date(Date.now() - 301_000)))]).toEqual([401, 401, 401, 401, 401]);
  expect([await row(), await seen('evt_1')]).toEqual([before, 0]);
  const big = 'x'.repeat(1024 * 1024 + 1);
  expect((await NOTICE(new Request('https://app.test/', { method: 'POST', body: big, headers: { 'stripe-signature': signNotice(big, 'whsec_prueba', new Date()) } }))).status).toBe(422);
  vi.mocked(billingProvider).mockReturnValue(undefined);
  expect(await send(good)).toBe(404);
});

test('a repeated notice counts once, also when both arrive together', async () => {
  const id = await hire(db, billing, company);
  const event = { id: `evt_${randomUUID().replaceAll('-', '')}` };
  expect(await Promise.all([notify(id, event), notify(id, event), notify(id, event)])).toEqual([200, 200, 200]);
  expect([await seen(event.id), (await run(sql`select 1 from subscription_payments`)).length, (await run(sql`select 1 from audit_log where entity_type = 'organization'`)).length]).toEqual([1, 1, 1]);
  // Even if something had changed: that has its own notice.
  billing.change(id, { state: 'unpaid', failedAt: inDays(0) });
  await notify(id, event);
  expect((await row())!.status).toBe('active');
});

test('the notice only says where to look: what it carries, late or invented, is not believed', async () => {
  const id = await hire(db, billing, company);
  const other = await createCompany(db);
  const extra = { status: 'canceled', customer: 'cus_x', metadata: { organization_id: other.id, plan: 'company' }, items: { data: [{ price: { lookup_key: 'contrucontrol_company_347884' } }] } };
  expect(await notify(id, { extra })).toBe(200);
  expect([await row(), await row(other)]).toEqual([expect.objectContaining({ plan: 'builder', status: 'active' }), undefined]);
});

test('a notice of another company or of nobody changes nothing, and is not asked for again', async () => {
  const [other, id] = [await createCompany(db), await hire(db, billing, company)];
  const theirs = await hire(db, billing, other, 'independent', 46284);
  await notify(id);
  const before = [await row(), await row(other)];
  const payments = async () => [(await run(sql`select 1 from subscription_payments`)).length, (await run(sql`select 1 from subscription_payments`, other)).length];
  const kept = await payments();
  // Somebody else's subscription that says to be of this company.
  billing.change(theirs, { organizationId: company.id });
  expect(await notify(theirs)).toBe(200);
  for (const organizationId of [null, 'x', randomUUID()]) { billing.change(theirs, { organizationId }); expect(await notify(theirs)).toBe(200); }
  expect([[await row(), await row(other)], await payments()]).toEqual([before, kept]);
  // Nobody asked for a plan here, so there is no customer to compare.
  const third = await createCompany(db);
  billing.change(theirs, { organizationId: third.id });
  await notify(theirs);
  expect(await row(third)).toBeUndefined();
});

test('a price that is not ours does not change the plan', async () => {
  const id = await hire(db, billing, company);
  billing.change(id, { plan: null });
  await notify(id);
  expect(await row()).toMatchObject({ plan: 'trial', status: 'trialing', id: null });
  billing.change(id, { plan: 'builder' });
  await notify(id);
  billing.change(id, { plan: 'gratis' });
  await notify(id);
  expect(await row()).toMatchObject({ plan: 'builder', status: 'active' });
});

test('a failed payment gives seven days, that more failures do not extend, and paying opens it again', async () => {
  const id = await hire(db, billing, company);
  await notify(id);
  const [failed, paidUntil] = [inDays(-2), inDays(-2.1)];
  billing.change(id, { state: 'unpaid', failedAt: failed, startsAt: paidUntil, endsAt: inDays(28) });
  await notify(id);
  const grace = second(new Date(Date.parse(failed) + 7 * 86_400_000).toISOString());
  const waiting = { status: 'past_due', grace_ends_at: grace, current_period_ends_at: second(paidUntil), read_only_since: null };
  expect(await plan()).toMatchObject(waiting);
  // The next month fails too.
  billing.change(id, { failedAt: inDays(0), startsAt: inDays(0) });
  await notify(id);
  expect(await plan()).toMatchObject(waiting);
  await run(sql`update subscriptions set grace_ends_at = now() - interval '1 hour'`);
  const over = await plan();
  expect(over).toMatchObject({ status: 'read_only', read_only_since: over.grace_ends_at });
  // It is also saved, always with its date, when there is a notice.
  await notify(id);
  expect(await row()).toMatchObject({ status: 'read_only', grace: expect.any(String) });
  expect((await plan()).read_only_since).toBe(over.grace_ends_at);
  billing.change(id, { state: 'paid', failedAt: null, endsAt: inDays(28) });
  await notify(id);
  expect(await plan()).toMatchObject({ status: 'active', grace_ends_at: null, read_only_since: null });
});

test('a subscription that ended leaves the company without it, and its late notices do not touch the next one', async () => {
  const id = await hire(db, billing, company);
  await notify(id);
  billing.change(id, { cancelsAt: inDays(10) });
  await notify(id);
  expect(await row()).toMatchObject({ status: 'cancelled', id });
  expect(await plan()).toMatchObject({ status: 'cancelled', read_only_since: null });
  const ended = inDays(-1);
  billing.change(id, { state: 'over', endedAt: ended });
  await notify(id);
  expect(await row()).toMatchObject({ status: 'cancelled', id: null });
  expect((await plan()).read_only_since).toBe(second(ended));
  const next = await hire(db, billing, company, 'company', 347884);
  await notify(next);
  await notify(id);
  expect(await row()).toMatchObject({ plan: 'company', status: 'active', id: next });
  // Two at once would charge twice: the second never replaces the first in silence, but its charge is listed.
  const twice = await hire(db, billing, company);
  await notify(twice);
  expect(await row()).toMatchObject({ plan: 'company', id: next });
  expect(await run(sql`select 1 from subscription_payments`)).toHaveLength(3);
  // Cancelled by the provider because nobody paid: the seven days are the same.
  billing.change(next, { state: 'unpaid', failedAt: inDays(-1), endedAt: inDays(0) });
  await notify(next);
  expect(await row()).toMatchObject({ status: 'past_due', id: null });
  // Nor do they touch a company that has none now.
  const left = await row();
  await notify(id);
  expect(await row()).toEqual(left);
});

test('what was read before never replaces what was read later', async () => {
  const id = await hire(db, billing, company);
  await notify(id);
  const { read } = billing;
  let answer = () => {};
  const waits = new Promise<void>((resolve) => { answer = resolve; });
  const old = await read(id);
  const slow = vi.fn(read).mockImplementationOnce(async () => { await waits; return old; });
  vi.mocked(billingProvider).mockReturnValue({ ...billing, read: slow });
  const first = notify(id);
  await vi.waitFor(() => expect(slow).toHaveBeenCalled(), 10_000);
  billing.change(id, { state: 'unpaid', failedAt: inDays(0) });
  expect(await notify(id)).toBe(200);
  answer();
  expect(await first).toBe(200);
  expect((await row())!.status).toBe('past_due');
  expect(slow).toHaveBeenCalledTimes(3); // it read again
});

test('nor does an answer that took longer, though it was asked for later', async () => {
  const id = await hire(db, billing, company);
  await notify(id);
  const old = await billing.read(id);
  const gates = [Promise.withResolvers<void>(), Promise.withResolvers<void>()] as const;
  const slow = vi.fn(billing.read)
    .mockImplementationOnce(async (one) => { await gates[0].promise; return billing.read(one); })
    .mockImplementationOnce(async () => { await gates[1].promise; return old; });
  vi.mocked(billingProvider).mockReturnValue({ ...billing, read: slow });
  const first = notify(id);
  await vi.waitFor(() => expect(slow).toHaveBeenCalledTimes(1), 10_000);
  const second = notify(id);
  await vi.waitFor(() => expect(slow).toHaveBeenCalledTimes(2), 10_000);
  billing.change(id, { state: 'unpaid', failedAt: inDays(0) });
  gates[0].resolve();
  expect([await first, (await row())!.status]).toEqual([200, 'past_due']);
  gates[1].resolve();
  expect([await second, (await row())!.status]).toEqual([200, 'past_due']);
});

test('a notice of a subscription that the provider does not find yet can come again', async () => {
  const event = { id: `evt_${randomUUID().replaceAll('-', '')}` };
  expect([await notify('sub_soon', event), await seen(event.id)]).toEqual([500, 0]);
});

test('if the provider does not answer, nothing is saved and the notice can come again', async () => {
  const id = await hire(db, billing, company);
  vi.mocked(billingProvider).mockReturnValue({ ...billing, read: async () => { throw new Error('down'); } });
  const event = { id: `evt_${randomUUID().replaceAll('-', '')}` };
  expect([await notify(id, event), await seen(event.id)]).toEqual([500, 0]);
  startBilling();
  vi.mocked(billingProvider).mockReturnValue(billing);
  expect([await notify(id, event), (await row())!.status]).toEqual([200, 'active']);
});
