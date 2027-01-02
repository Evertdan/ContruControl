import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { POST as KEEP } from '@/app/api/account/close/cancel/route';
import { POST as CLOSE } from '@/app/api/account/close/route';
import { DELETE as RESUME, POST as CANCEL } from '@/app/api/settings/subscription/cancel/route';
import { POST as CHECKOUT } from '@/app/api/settings/subscription/checkout/route';
import { GET as PLAN } from '@/app/api/settings/subscription/route';
import { eraseClosedAccounts } from '@/core/account/application/close-account';
import { watchAll } from '@/core/notifications/application/watch';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { billingProvider } from '@/lib/server/billing';
import type { FakeBilling } from '@/lib/server/billing/fake';
import { currentIdentity } from '@/lib/server/session';
import { hire, inDays, notify, startBilling } from './billing';
import { createCompany, signIn } from './fixtures';

// As if the copy had everything, or nothing would be erased.
vi.mock('@/core/account/domain/copy-content', () => ({ missingFromCopy: [] }));
vi.mock('@/lib/server/session', () => ({ currentIdentity: vi.fn(async () => null) }));
vi.mock('@/lib/server/billing', () => ({ billingProvider: vi.fn() }));

const [url, ownerUrl] = [process.env.INTEGRATION_DATABASE_URL!, process.env.INTEGRATION_DATABASE_ADMIN_URL!];
const [db, owner] = [createDatabase(url), createDatabase(ownerUrl)];
let company: Awaited<ReturnType<typeof createCompany>>;
let billing: FakeBilling;
beforeAll(async () => { await applyMigrations(ownerUrl); vi.stubEnv('DATABASE_URL', url); });
beforeEach(async () => {
  vi.stubEnv('ERASE_CLOSED_ACCOUNTS', '');
  billing = startBilling();
  company = await createCompany(db);
  vi.mocked(currentIdentity).mockResolvedValue(await signIn(company, 'admin'));
});
afterAll(() => Promise.all([db.$client.end(), owner.$client.end()]));

const run = async (query: ReturnType<typeof sql>, where = company) => (await where.run((tx) => tx.execute(query))).rows;
const post = (body: object = {}) => new Request('https://app.test/', { method: 'POST', body: JSON.stringify(body) });
const plan = async () => (await PLAN(new Request('https://app.test/'))).json();
const close = async () => (await CLOSE(post({ name: 'Constructora ficticia', has_downloaded: true }))).status;
const keepAccount = async () => (await KEEP(post())).status;
const resume = async () => (await RESUME(post())).status;
const cancel = async () => (await CANCEL(post())).status;
async function checkout() {
  const { plans, first_charge_at } = await plan();
  return (await CHECKOUT(post({ id: randomUUID(), plan: 'builder', total_cents: plans[1].total_cents, first_charge_at, accepts_charges: true }))).status;
}
const isDown = () => vi.mocked(billingProvider).mockReturnValue({ ...billing, read: async () => { throw new Error('down'); }, cancel: async () => { throw new Error('down'); }, dropCheckout: async () => { throw new Error('down'); } });
const isBack = () => vi.mocked(billingProvider).mockReturnValue(billing);
/** What was asked for is done, and then the provider stops answering. */
function losesAnswer() {
  let isLost = false;
  const then = (work: (id: string) => Promise<void>) => async (id: string) => { await work(id); isLost = true; };
  vi.mocked(billingProvider).mockReturnValue({ ...billing, resume: then(billing.resume), cancel: then((id) => billing.cancel(id, 'period_end')), read: async (id) => { if (isLost) throw new Error('down'); return billing.read(id); } });
}
const page = () => [...billing.checkouts.values()].at(-1)!;
const eraseAll = vi.fn<(id: string) => Promise<void>>(async () => {});
/** What runs every hour. No files here. */
const everyHour = () => eraseClosedAccounts({ db, storage: { eraseAll } } as unknown as Parameters<typeof eraseClosedAccounts>[0]);
const goBack = (days: number, by: string | null = 'user') => owner.execute(sql`update organizations set closure_requested_at = now() - make_interval(days => ${days}), closure_requested_by = ${by} where id = ${company.id}`);
/** Nothing is left to wait for: both notices went out with their time. */
async function ripen() {
  vi.stubEnv('ERASE_CLOSED_ACCOUNTS', 'on');
  await goBack(40);
  for (const hours of [8 * 24, 25]) {
    await watchAll(db, [company.id]);
    await run(sql`update notifications set created_at = now() - make_interval(hours => ${hours}) where type = 'account'`);
  }
}
const exists = async () => (await db.execute(sql`select 1 from organizations where id = ${company.id}`)).rows.length === 1;
const remote = (id: string) => billing.subscriptions.get(id)!;

test('closing the account ends the charges, and changing one\'s mind does not start them again', async () => {
  const id = await hire(db, billing, company);
  await notify(id);
  expect(await close()).toBe(200);
  expect(remote(id).cancelsAt).toBe(remote(id).endsAt);
  expect(await plan()).toMatchObject({ status: 'cancelled', is_hired: true, closes_at: expect.any(String), read_only_since: null });
  expect([await checkout(), await resume()]).toEqual([409, 409]);
  expect(await keepAccount()).toBe(200);
  expect(await plan()).toMatchObject({ status: 'cancelled', is_hired: true, closes_at: null });
  expect(remote(id).cancelsAt).not.toBeNull();
  expect([await resume(), remote(id).cancelsAt]).toEqual([200, null]);
});

test('closing also ends what is owed, what is being paid and what was paid without a notice yet', async () => {
  const id = await hire(db, billing, company);
  await notify(id);
  billing.change(id, { state: 'unpaid', failedAt: inDays(-1) });
  expect([await close(), remote(id).state]).toEqual([200, 'over']);
  await keepAccount();
  expect(await checkout()).toBe(200);
  await close();
  expect([...billing.checkouts.values()].map(({ status }) => status)).toEqual(['complete', 'expired']);
  await keepAccount();
  await checkout();
  const unseen = billing.pay([...billing.checkouts.values()].at(-1)!.id);
  await close();
  expect(remote(unseen).cancelsAt).not.toBeNull();
});

test('a page that was being prepared while the account closed cannot be paid', async () => {
  const gate = Promise.withResolvers<void>();
  const slow = vi.fn(async (order: Parameters<FakeBilling['startCheckout']>[0]) => { await gate.promise; return billing.startCheckout(order); });
  vi.mocked(billingProvider).mockReturnValue({ ...billing, startCheckout: slow });
  const asked = checkout();
  await vi.waitFor(() => expect(slow).toHaveBeenCalled());
  await close();
  gate.resolve();
  expect(await asked).toBe(409);
  expect([...billing.checkouts.values()].map(({ status }) => status)).toEqual(['expired']);
});

test('if the provider is down, the account closes and the charges end as soon as it is back', async () => {
  const id = await hire(db, billing, company);
  await notify(id);
  isDown();
  expect(await close()).toBe(200);
  await everyHour();
  expect(remote(id).cancelsAt).toBeNull();
  isBack();
  await everyHour();
  expect(remote(id).cancelsAt).not.toBeNull();
  expect(await plan()).toMatchObject({ status: 'cancelled' });
});

test('closing asks the provider, though here the plan seems to be cancelled already', async () => {
  const id = await hire(db, billing, company);
  await notify(id);
  await close();
  await keepAccount();
  losesAnswer();
  expect([await resume(), remote(id).cancelsAt, (await plan()).status]).toEqual([500, null, 'cancelled']);
  isBack();
  expect(await close()).toBe(200);
  expect(remote(id).cancelsAt).not.toBeNull();
});

test('closing ends at once what was paid for a plan that nobody here knows', async () => {
  await checkout();
  const id = billing.pay(page().id);
  billing.change(id, { plan: null });
  await close();
  expect(remote(id).state).toBe('over');
});

test('the plan says when it is charged next, also if closing could not end it and was undone', async () => {
  const id = await hire(db, billing, company);
  await notify(id);
  isDown();
  await close();
  await keepAccount();
  const { status, current_period_ends_at, next_charge_at } = await plan();
  expect([status, next_charge_at]).toEqual(['active', current_period_ends_at]);
  isBack();
  await close();
  await keepAccount();
  expect(await plan()).toMatchObject({ status: 'cancelled', next_charge_at: null });
});

test('not even a file is erased until the plan ended, and then the company goes', async () => {
  const id = await hire(db, billing, company);
  await notify(id);
  await ripen();
  const hasStarted = async () => (await run(sql`select erasure_started_at is not null as has from organizations where id = ${company.id}`))[0]!.has;
  for (const fail of [isDown, () => vi.mocked(billingProvider).mockReturnValue(undefined)]) {
    fail();
    await everyHour();
    expect([await exists(), await hasStarted()]).toEqual([true, false]);
  }
  expect(eraseAll).not.toHaveBeenCalledWith(company.id);
  isBack();
  await everyHour();
  expect([await exists(), remote(id).state, eraseAll.mock.calls.flat().includes(company.id)]).toEqual([false, 'over', true]);
});

test('what was paid lasts while a notice of the erasing is still to come, or while nobody knows who asked', async () => {
  const id = await hire(db, billing, company);
  await notify(id);
  vi.stubEnv('ERASE_CLOSED_ACCOUNTS', 'on');
  for (const by of ['user', null]) {
    billing.change(id, { cancelsAt: null });
    await goBack(40, by);
    await everyHour();
    expect([remote(id).state, remote(id).cancelsAt, await exists()]).toEqual(['paid', remote(id).endsAt, true]);
  }
  expect(await checkout()).toBe(409); // also while it must be asked again
  billing.change(id, { cancelsAt: null });
  expect([await close(), remote(id).cancelsAt]).toEqual([200, remote(id).endsAt]);
});

test('a payment that arrives once the erasing began neither stops it nor is charged again, also with the erasing off', async () => {
  const id = await hire(db, billing, company);
  await ripen();
  eraseAll.mockImplementation(async (one) => { if (one === company.id) throw new Error('503'); });
  await everyHour();
  eraseAll.mockReset();
  await notify(id); // nobody knew of this plan
  expect(await run(sql`select status, provider_subscription_id as id from subscriptions`)).toEqual([{ status: 'active', id }]);
  vi.stubEnv('ERASE_CLOSED_ACCOUNTS', '');
  await everyHour();
  expect([await exists(), remote(id).cancelsAt, await keepAccount()]).toEqual([true, remote(id).endsAt, 409]);
  vi.stubEnv('ERASE_CLOSED_ACCOUNTS', 'on');
  await everyHour();
  expect([await exists(), remote(id).state]).toEqual([false, 'over']);
});

test('a page that was paid while another was asked for is found, and no other one is opened', async () => {
  const { reconcilePlans } = await import('@/core/billing/application/stop-and-review');
  const down = async () => { throw new Error('down'); };
  const paidNow = async (id: string) => billing.pay(id);
  const cases = [{ dropCheckout: async (id: string) => { await paidNow(id); return down(); } }, { dropCheckout: paidNow, read: down }, { dropCheckout: paidNow, read: async () => null }];
  for (const failure of cases) {
    company = await createCompany(db);
    vi.mocked(currentIdentity).mockResolvedValue(await signIn(company, 'admin'));
    isBack();
    await checkout();
    const [first, before] = [page(), billing.checkouts.size];
    vi.mocked(billingProvider).mockReturnValue({ ...billing, ...failure });
    expect([await checkout(), billing.checkouts.size]).toEqual([500, before]);
    await run(sql`update subscriptions set checkout_consent_id = null`); // however long ago it was
    isBack();
    await reconcilePlans(db);
    expect(await run(sql`select status, provider_subscription_id as id from subscriptions`)).toEqual([{ status: 'active', id: first.subscriptionId }]);
  }
  // One whose price is not ours gives no plan, but it is charged: there is no second one.
  company = await createCompany(db);
  vi.mocked(currentIdentity).mockResolvedValue(await signIn(company, 'admin'));
  await checkout();
  billing.change(billing.pay(page().id), { plan: null });
  const before = billing.checkouts.size;
  expect([await checkout(), billing.checkouts.size]).toEqual([409, before]);
});

test('every day a page is forgotten only if it cannot be paid and nothing lives of it', async () => {
  const { reconcilePlans } = await import('@/core/billing/application/stop-and-review');
  const saved = async () => (await run(sql`select provider_checkout_id as id from subscriptions`))[0]!.id;
  await checkout();
  await reconcilePlans(db);
  expect(await saved()).toBe(page().id);
  const id = billing.pay(page().id);
  billing.change(id, { plan: null });
  await reconcilePlans(db);
  expect(await saved()).toBe(page().id);
  billing.change(id, { state: 'over', endedAt: inDays(0) });
  await reconcilePlans(db);
  expect(await saved()).toBeNull();
  await checkout();
  await billing.dropCheckout(page().id);
  await reconcilePlans(db);
  expect(await saved()).toBeNull();
});

test('what was cancelled or resumed without an answer is right the next day', async () => {
  const { reconcilePlans } = await import('@/core/billing/application/stop-and-review');
  const id = await hire(db, billing, company);
  await notify(id);
  for (const [change, before, after] of [[cancel, 'active', 'cancelled'], [resume, 'cancelled', 'active']] as const) {
    losesAnswer();
    expect([await change(), (await plan()).status]).toEqual([500, before]);
    isBack();
    await reconcilePlans(db);
    expect((await plan()).status).toBe(after);
  }
});

test('every day the plans are looked at again, and one that fails does not stop the others', async () => {
  const { reconcilePlans } = await import('@/core/billing/application/stop-and-review');
  const add = async (change: Parameters<FakeBilling['change']>[1], saved = sql`current_period_ends_at = now() + interval '9 days'`) => {
    const one = await createCompany(db);
    const id = await hire(db, billing, one);
    await notify(id);
    billing.change(id, change);
    await run(sql`update subscriptions set ${saved}`, one);
    return { one, id };
  };
  const past = sql`current_period_ends_at = now() - interval '1 day'`;
  const [quiet, ended, renewed, paid, broken] = [await add({}), await add({ state: 'over', endedAt: inDays(-1) }, past), await add({ endsAt: inDays(29) }, past), await add({}, sql`status = 'read_only', grace_ends_at = now() - interval '2 days'`), await add({}, past)];
  // Paid on the page, and nobody said so.
  await checkout();
  const unseen = billing.pay([...billing.checkouts.values()].at(-1)!.id);
  const read = vi.fn(async (id: string) => { if (id === broken.id) throw new Error('down'); return billing.read(id); });
  vi.mocked(billingProvider).mockReturnValue({ ...billing, read });
  await reconcilePlans(db);
  const state = async (one: typeof company) => (await run(sql`select status, provider_subscription_id as id, current_period_ends_at > now() as runs from subscriptions`, one))[0];
  const asked = read.mock.calls.map(([id]) => id); // there are companies of the other tests too
  expect(asked).toEqual(expect.arrayContaining([quiet.id, ended.id, renewed.id, paid.id, broken.id, unseen]));
  expect([await state(quiet.one), await state(ended.one), await state(renewed.one), await state(paid.one), await state(company)]).toEqual([
    { status: 'active', id: quiet.id, runs: true }, { status: 'cancelled', id: null, runs: false }, { status: 'active', id: renewed.id, runs: true }, { status: 'active', id: paid.id, runs: true }, { status: 'active', id: unseen, runs: true },
  ]);
});
