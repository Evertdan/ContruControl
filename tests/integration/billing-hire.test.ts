import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { DELETE as KEEP, POST as CANCEL } from '@/app/api/settings/subscription/cancel/route';
import { POST as CHECKOUT } from '@/app/api/settings/subscription/checkout/route';
import { GET as PAYMENTS } from '@/app/api/settings/subscription/payments/route';
import { GET as PLAN } from '@/app/api/settings/subscription/route';
import { reconcilePlans } from '@/core/billing/application/stop-and-review';
import type { Role } from '@/core/shared/permissions';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { billingProvider } from '@/lib/server/billing';
import type { FakeBilling } from '@/lib/server/billing/fake';
import { currentIdentity } from '@/lib/server/session';
import { DAY, hire, inDays, keeping, notify, second, startBilling } from './billing';
import { createCompany, reason, signIn } from './fixtures';

vi.mock('@/lib/server/session', () => ({ currentIdentity: vi.fn(async () => null) }));
// The files share a database, and this provider does not know the pages of the others: reviewing them would forget them.
vi.mock('@/db/organizations', async (original) => ({ ...(await original<object>()), organizationIds: async () => [...new Set([...billing.checkouts.values()].map(({ order }) => order.organizationId))] }));
vi.mock('@/lib/server/billing', () => ({ billingProvider: vi.fn() }));

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
let company: Awaited<ReturnType<typeof createCompany>>;
let billing: FakeBilling;
beforeAll(async () => { await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!); vi.stubEnv('DATABASE_URL', url); });
beforeEach(async () => { billing = startBilling(); company = await createCompany(db); await as('admin'); });
afterAll(() => db.$client.end());

const as = async (role: Role) => vi.mocked(currentIdentity).mockResolvedValue(await signIn(company, role));
const run = async (query: ReturnType<typeof sql>) => (await company.run((tx) => tx.execute(query))).rows;
const read = async (answer: Response) => ({ status: answer.status, body: await answer.json() });
const request = (method: string, body?: object) => new Request('https://app.test/', { method, headers: { 'x-forwarded-for': '10.0.0.1, 203.0.113.7' }, ...(body && { body: JSON.stringify(body) }) });
const plan = async () => (await PLAN(request('GET'))).json();
/** With what the screen says that will happen. */
const cancel = async (ends = 'period_end') => read(await CANCEL(request('POST', { ends })));
const keep = async (more: object = {}) => read(await KEEP(request('DELETE', keeping(await plan(), more))));
const payments = async () => read(await PAYMENTS(request('GET')));
/** Asks with what the screen shows. */
async function checkout(more: object = {}, name = 'builder') {
  const { plans, first_charge_at } = await plan();
  const { total_cents } = plans.find((one: { id: string }) => one.id === name);
  return read(await CHECKOUT(request('POST', { id: randomUUID(), plan: name, total_cents, first_charge_at, accepts_charges: true, ...more })));
}
const endTrial = () => run(sql`insert into subscriptions (id, organization_id, created_by, plan, status, trial_ends_at) values (${randomUUID()}, ${company.id}, 'system', 'trial', 'trialing', now() - interval '1 day')`);
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const opened = () => [...billing.checkouts.values()];
const consents = () => run(sql`select * from subscription_consents order by created_at`);

test('without a provider the plan is shown as always, and says that it cannot be paid yet', async () => {
  vi.mocked(billingProvider).mockReturnValue(undefined);
  expect(await plan()).toMatchObject({ status: 'trialing', can_pay: false, is_hired: false });
  for (const answer of [await checkout(), await cancel(), await keep()]) expect(answer).toMatchObject({ status: 409, body: { error: { code: 'INVALID_TRANSITION', message: 'Todavía no se puede pagar el plan desde la app.' } } });
  expect(await payments()).toEqual({ status: 200, body: { items: [] } });
  expect(await consents()).toEqual([]);
});

test('hiring in the trial keeps it: the charge starts when it ends, and nothing changes until it is confirmed', async () => {
  const before = await plan();
  expect(before).toMatchObject({ can_pay: true, is_hired: false, first_charge_at: before.trial_ends_at });
  expect(before.plans.map((one: { total_cents: number }) => one.total_cents)).toEqual([46284, 139084, 347884]);
  const { status, body } = await checkout();
  expect([status, body]).toEqual([200, { url: expect.stringMatching(/^https:\/\/checkout/) }]);
  expect(await plan()).toMatchObject({ plan: 'trial', status: 'trialing', trial_ends_at: before.trial_ends_at });
  const [{ order, id }] = opened() as [ReturnType<typeof opened>[number]];
  expect(order).toMatchObject({ organizationId: company.id, plan: 'builder', totalCents: 139084, firstChargeAt: before.first_charge_at });
  await notify(billing.pay(id));
  expect(await plan()).toMatchObject({ plan: 'builder', status: 'active', is_hired: true, current_period_ends_at: before.trial_ends_at, first_charge_at: before.trial_ends_at });
  expect((await payments()).body.items).toEqual([]);
});

test('the consent is saved as it was read, with who, when and from where, and cannot change', async () => {
  await endTrial();
  const shown = (await plan()).plans[1].consent_text;
  expect(shown).toContain('$1,390.84, IVA incluido, por el plan Constructora');
  for (const more of [{ accepts_charges: false }, { accepts_charges: undefined }, { total_cents: 119900 }, { plan: 'trial' }, { id: 'x' }]) expect(await checkout(more)).toMatchObject({ status: 422 });
  expect([await consents(), opened()]).toEqual([[], []]);
  await checkout();
  const { userId } = (await currentIdentity())!;
  expect(await consents()).toMatchObject([{ created_by: userId, plan: 'builder', subtotal_cents: '119900', tax_cents: '19184', total_cents: '139084', frequency: 'month', first_charge_at: null, accepted_text: shown, ip_address: '203.0.113.7' }]);
  expect(await reason(run(sql`update subscription_consents set total_cents = 1`))).not.toBe('none');
});

test('nobody is charged sooner than what they accepted', async () => {
  const { first_charge_at } = await plan();
  await endTrial();
  expect(await checkout({ first_charge_at })).toMatchObject({ status: 422, body: { error: { fields: { first_charge_at: expect.any(String) } } } });
  expect(opened()).toEqual([]);
});

test('only an Admin pays, cancels and sees the payments, also after the plan ended', async () => {
  for (const role of ['manager', 'resident', 'accountant'] as const) {
    await as('admin');
    const { plans, first_charge_at } = await plan();
    await as(role);
    const asked = { id: randomUUID(), plan: 'builder', total_cents: plans[1].total_cents, first_charge_at, accepts_charges: true };
    expect([(await CHECKOUT(request('POST', asked))).status, (await cancel()).status, (await KEEP(request('DELETE', keeping({ keep: null })))).status, (await payments()).status]).toEqual([403, 403, 403, 403]);
  }
  await as('admin');
  await endTrial();
  expect((await plan()).status).toBe('read_only');
  expect((await checkout()).status).toBe(200);
  await notify(billing.pay(opened()[0]!.id));
  expect(await plan()).toMatchObject({ status: 'active', read_only_since: null });
  expect((await payments()).body.items).toMatchObject([{ subtotal_cents: 119900, tax_cents: 19184, total_cents: 139084 }]);
});

test('asking again with the same id gives the same checkout, and another one closes the first', async () => {
  const id = randomUUID();
  const first = await checkout({ id });
  expect(await checkout({ id })).toEqual(first);
  expect([opened().length, (await consents()).length]).toEqual([1, 1]);
  expect(await checkout({ id }, 'company')).toMatchObject({ status: 409, body: { error: { code: 'IDEMPOTENCY_CONFLICT' } } });
  await checkout({}, 'company');
  expect(opened().map(({ status }) => status)).toEqual(['expired', 'open']);
  // The id of another company is not a way into it.
  const other = company;
  company = await createCompany(db);
  await as('admin');
  expect((await checkout({ id })).status).toBe(409);
  company = other;
});

test('two at the same time leave only one that can be paid, and it is one that was answered', async () => {
  const answers = await Promise.all([checkout(), checkout({}, 'company'), checkout({}, 'independent')]);
  const open = opened().filter(({ status }) => status === 'open');
  expect(open).toHaveLength(1);
  expect(answers.filter(({ status }) => status === 200).map(({ body }) => body.url)).toContain(`https://checkout.example.test/${open[0]!.id}`);
});

test('the same request twice at once gives both the same page, and it can be paid', async () => {
  for (let time = 0; time < 3; time += 1) { // the later ones replace a page that was already there
    const id = randomUUID();
    const [one, two] = await Promise.all([checkout({ id }), checkout({ id })]);
    expect([one!.status, two]).toEqual([200, one]);
    const open = opened().filter(({ status }) => status === 'open').map((page) => `https://checkout.example.test/${page.id}`);
    expect(open).toEqual([one!.body.url]);
  }
});

test('two equal requests give the same page whichever waits for the provider, before or after it acts', async () => {
  await checkout();
  for (const step of ['findCheckout', 'dropCheckout', 'createCustomer', 'startCheckout'] as const) for (const late of [0, 1]) for (const isBefore of [true, false]) {
    if (step === 'createCustomer') { company = await createCompany(db); await as('admin'); } // only the first time
    let turn = 0;
    const both = Promise.withResolvers<void>();
    const slow = async (...given: never[]) => {
      const waits = turn++ === late;
      if (turn === 2) both.resolve();
      await both.promise; // the two are here before either goes on
      if (waits && isBefore) await wait(200);
      const answer = await (billing[step] as (...all: never[]) => Promise<unknown>)(...given);
      if (waits && !isBefore) await wait(200);
      return answer;
    };
    vi.mocked(billingProvider).mockReturnValue({ ...billing, [step]: slow });
    const id = randomUUID();
    const [one, two] = await Promise.all([checkout({ id }), checkout({ id })]);
    const customer = (await run(sql`select provider_customer_id as id from subscriptions`))[0]!.id;
    const open = opened().filter(({ status, order }) => status === 'open' && order.customerId === customer).map((page) => `https://checkout.example.test/${page.id}`);
    expect([step, late, isBefore, one, two, open]).toEqual([step, late, isBefore, { status: 200, body: { url: open[0] } }, one, [expect.any(String)]]);
  }
});

test('the daily review does not forget a page that is being replaced', async () => {
  await checkout();
  const gate = Promise.withResolvers<void>();
  const slow = vi.fn(async (order: Parameters<FakeBilling['startCheckout']>[0]) => { await gate.promise; return billing.startCheckout(order); });
  vi.mocked(billingProvider).mockReturnValue({ ...billing, startCheckout: slow });
  const id = randomUUID();
  const asked = [checkout({ id }), checkout({ id })];
  await vi.waitFor(() => expect(slow).toHaveBeenCalledTimes(2), 10_000);
  await reconcilePlans(db); // the page of before is already closed
  gate.resolve();
  const [one, two] = await Promise.all(asked);
  expect([one!.status, two]).toEqual([200, one]);
  expect(opened().map(({ status }) => status)).toEqual(['expired', 'open']);
});

test('a request that was already used never hires again', async () => {
  await endTrial();
  const id = randomUUID();
  await checkout({ id });
  const hired = billing.pay(opened()[0]!.id);
  await notify(hired);
  billing.change(hired, { state: 'over', endedAt: inDays(-1) });
  await notify(hired);
  billing.checkouts.clear(); // the provider forgets the requests of the day before
  expect(await checkout({ id })).toMatchObject({ status: 409, body: { error: { code: 'IDEMPOTENCY_CONFLICT' } } });
  // Nor one that was left halfway a day ago.
  const old = randomUUID();
  await run(sql`insert into subscription_consents (id, organization_id, created_by, created_at, plan, subtotal_cents, tax_cents, total_cents, frequency, accepted_text, ip_address) values (${old}, ${company.id}, 'user', now() - interval '25 hours', 'builder', 119900, 19184, 139084, 'month', 'x', 'x')`);
  await run(sql`update subscriptions set checkout_consent_id = ${old}, provider_checkout_url = null`);
  expect((await checkout({ id: old })).status).toBe(409);
  expect(opened()).toEqual([]);
});

test('if the provider fails while hiring, the same request can be sent again', async () => {
  const id = randomUUID();
  vi.mocked(billingProvider).mockReturnValue({ ...billing, startCheckout: async () => { throw new Error('down'); } });
  expect((await checkout({ id })).status).toBe(500);
  vi.mocked(billingProvider).mockReturnValue(billing);
  expect((await checkout({ id })).status).toBe(200);
});

test('a checkout that was paid without a notice yet is not charged again', async () => {
  await checkout();
  billing.pay(opened()[0]!.id);
  expect(await checkout()).toMatchObject({ status: 409, body: { error: { message: 'Ya tienes ese plan.' } } });
  expect(opened().filter(({ status }) => status === 'open')).toEqual([]);
  expect(await plan()).toMatchObject({ plan: 'builder', status: 'active' }); // and it is now known
});

test('a company with a plan does not hire another one, and hires it after the first one ends', async () => {
  const id = await hire(db, billing, company, 'independent', 46284);
  await notify(id);
  expect(await checkout({}, 'independent')).toMatchObject({ status: 409, body: { error: { message: 'Ya tienes ese plan.' } } });
  expect(await checkout({}, 'company')).toMatchObject({ status: 409, body: { error: { code: 'INVALID_TRANSITION', message: expect.stringContaining('Cámbialo en Ajustes, en Plan y pago') } } });
  expect([billing.subscriptions.get(id)!.plan, await consents(), opened().length]).toEqual(['independent', [], 1]);
  expect(await plan()).toMatchObject({ plan: 'independent', limits: { projects: 4 } });
  await cancel();
  expect((await checkout({}, 'company')).status).toBe(409);
  billing.change(id, { state: 'over', endedAt: inDays(-1) });
  await notify(id);
  expect((await checkout({}, 'company')).status).toBe(200);
});

test('what is owed is paid where the provider says, before anything else', async () => {
  const id = await hire(db, billing, company);
  await notify(id);
  billing.change(id, { state: 'unpaid', failedAt: inDays(-8), startsAt: inDays(-8) });
  await notify(id);
  expect((await plan()).status).toBe('read_only');
  expect((await checkout({}, 'company')).status).toBe(409);
  expect(await checkout()).toEqual({ status: 200, body: { url: `https://invoice.example.test/${id}` } });
  expect(opened()).toHaveLength(1);
  vi.mocked(billingProvider).mockReturnValue({ ...billing, payLink: async () => null });
  expect(await checkout()).toMatchObject({ status: 409, body: { error: { message: expect.stringContaining('cancela tu plan') } } });
});

test('cancelling keeps what was paid, can be undone, and repeating it changes nothing', async () => {
  expect([(await cancel()).status, (await keep()).status]).toEqual([409, 409]);
  const id = await hire(db, billing, company);
  await notify(id);
  const ends = second(billing.subscriptions.get(id)!.endsAt);
  for (let time = 0; time < 2; time += 1) expect(await cancel()).toMatchObject({ status: 200, body: { status: 'cancelled', current_period_ends_at: ends, read_only_since: null } });
  expect((await checkout({}, 'company')).status).toBe(409);
  for (let time = 0; time < 2; time += 1) expect(await keep()).toMatchObject({ status: 200, body: { status: 'active', current_period_ends_at: ends } });
  const { userId } = (await currentIdentity())!;
  expect(await run(sql`select summary, created_by from audit_log where created_by = ${userId} order by created_at`)).toMatchObject([{ summary: 'El plan Constructora está cancelado.' }, { summary: 'El plan Constructora quedó activo.' }]);
  await cancel();
  billing.change(id, { state: 'over', endedAt: inDays(-1) });
  // It ended and the notice did not arrive: it is not undone, and hiring starts again.
  expect((await keep()).status).toBe(409);
  expect((await plan()).status).toBe('cancelled');
  expect((await checkout()).status).toBe(200);
  expect(opened()).toHaveLength(2);
});

test('cancelling what is owed ends it at once, so nobody is charged later', async () => {
  const id = await hire(db, billing, company);
  await notify(id);
  billing.change(id, { state: 'unpaid', failedAt: inDays(-1) });
  await notify(id);
  expect(await cancel('now')).toMatchObject({ status: 200, body: { status: 'cancelled', is_hired: false, hired_price: null, read_only_since: expect.any(String) } });
  expect(billing.subscriptions.get(id)!.state).toBe('over');
});

test('cancelling what is owed does not move the day when the company was left without a plan', async () => {
  const id = await hire(db, billing, company);
  await notify(id);
  billing.change(id, { state: 'unpaid', failedAt: inDays(-10), startsAt: inDays(-10) });
  await notify(id);
  const { read_only_since } = await plan();
  expect(Date.parse(read_only_since)).toBeLessThan(Date.now() - 2 * DAY);
  expect(await cancel('now')).toMatchObject({ status: 200, body: { status: 'cancelled', read_only_since } });
});

test('cancelling never ends otherwise than what the person read', async () => {
  const id = await hire(db, billing, company);
  await notify(id);
  for (const ends of ['', 'later']) expect(await cancel(ends)).toMatchObject({ status: 422, body: { error: { fields: { ends: expect.any(String) } } } });
  // The charge failed and its notice did not arrive: the screen still says that the plan lasts.
  billing.change(id, { state: 'unpaid', failedAt: inDays(-1) });
  expect((await plan()).status).toBe('active');
  expect(await cancel()).toMatchObject({ status: 409, body: { error: { code: 'INVALID_TRANSITION', message: expect.stringContaining('terminaría en este momento') } } });
  expect(billing.subscriptions.get(id)).toMatchObject({ state: 'unpaid', cancelsAt: null, endedAt: null });
  expect((await plan()).status).toBe('past_due'); // what the person sees now, to decide again
  // And the other way: it was paid while the screen said that it was owed.
  billing.change(id, { state: 'paid', failedAt: null });
  expect(await cancel('now')).toMatchObject({ status: 409, body: { error: { code: 'INVALID_TRANSITION', message: expect.stringContaining('hasta el final de lo pagado') } } });
  expect(billing.subscriptions.get(id)).toMatchObject({ cancelsAt: null, endedAt: null });
  expect(await cancel()).toMatchObject({ status: 200, body: { status: 'cancelled', is_hired: true } });
});

test('the next charge is of the price that was hired, though the plan costs something else today', async () => {
  expect((await plan()).hired_price).toBeNull();
  // Hired when it cost $1,000 and its VAT.
  const id = await hire(db, billing, company, 'builder', 116000);
  await notify(id);
  const now = await plan();
  expect(now).toMatchObject({ is_hired: true, hired_price: { subtotal_cents: 100000, tax_cents: 16000, total_cents: 116000 } });
  expect(now.plans[1].total_cents).toBe(139084);
  // A price that is not ours is not guessed.
  billing.change(id, { plan: null, totalCents: null });
  await notify(id);
  expect(await plan()).toMatchObject({ plan: 'builder', is_hired: true, hired_price: null });
});

test('a plan that was paid without a notice yet can be cancelled', async () => {
  await checkout();
  const id = billing.pay(opened()[0]!.id);
  expect(await cancel()).toMatchObject({ status: 200, body: { status: 'cancelled', is_hired: true } });
  expect(billing.subscriptions.get(id)!.cancelsAt).not.toBeNull();
});
