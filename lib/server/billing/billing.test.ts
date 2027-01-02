import { createHmac } from 'node:crypto';
import { afterEach, expect, test, vi } from 'vitest';
import { parseEnv } from '../env.ts';
import { billingProvider } from './index.ts';
import { signNotice, verifySignature } from './signature.ts';
import { stripeBilling } from './stripe.ts';

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

const [secret, now] = ['whsec_prueba', new Date('2027-01-10T12:00:00Z')];
const bytes = (text: string) => new TextEncoder().encode(text);
const at = (seconds: number) => new Date(now.getTime() + seconds * 1000);

test('a signature is of these bytes, of our secret and recent', () => {
  const body = '{"id":"evt_1","n":"ñ"}';
  const good = signNotice(body, secret, now);
  const seconds = now.getTime() / 1000;
  // As the documentation of the provider builds it.
  expect(good).toBe(`t=${seconds},v1=${createHmac('sha256', secret).update(`${seconds}.${body}`).digest('hex')}`);
  const check = (text: string, header: string | null, when = now) => verifySignature(bytes(text), header, secret, when);
  expect([check(body, good), check(body, good, at(300)), check(body, good, at(-300))]).toEqual([true, true, true]);
  // While the secret is being replaced there are two, and there may be entries that nobody knows.
  expect(check(body, `${good.replace(',', `,v1=${'0'.repeat(64)},destination=we_1,`)},v0=abc`)).toBe(true);
  expect([check(`${body} `, good), check(body, good, at(301)), check(body, good, at(-301))]).toEqual([false, false, false]);
  expect(check(body, signNotice(body, 'whsec_otro', now))).toBe(false);
  expect(check(body, good.replace(/t=\d+/, `t=${seconds + 1}`))).toBe(false);
  for (const header of [null, '', 't=1', `t=${seconds}`, `t=${seconds},v1=`, `t=${seconds},v1=zz`, `t=x,v1=${'0'.repeat(64)}`, good.replace('v1=', 'v0=')]) expect(check(body, header)).toBe(false);
});

const price = { lookup_key: 'contrucontrol_builder_139084', unit_amount: 139084, currency: 'mxn', recurring: { interval: 'month', interval_count: 1 } };
const [start, end] = [1_800_000_000, 1_802_678_400];
const iso = (seconds: number) => new Date(seconds * 1000).toISOString();
const remote = (more: object = {}, thePrice: object = price) => ({
  id: 'sub_1', customer: 'cus_1', status: 'active', metadata: { organization_id: 'org' }, cancel_at_period_end: false, cancel_at: null, ended_at: null, cancellation_details: { reason: null },
  items: { data: [{ id: 'si_1', quantity: 1, current_period_start: start, current_period_end: end, price: thePrice }] }, latest_invoice: { id: 'in_1', status: 'paid', hosted_invoice_url: 'https://invoice.stripe.com/i/1', status_transitions: { finalized_at: start + 3600 } }, ...more,
});
type Call = { method: string; path: string; fields: Record<string, string>; headers: Record<string, string> };
/** Answers in order, and keeps what was asked. Nothing goes out. */
function network(...answers: (object | [number, object])[]) {
  const calls: Call[] = [];
  vi.stubGlobal('fetch', vi.fn(async (address: string, { method, headers, body }: { method: string; headers: Record<string, string>; body?: URLSearchParams }) => {
    const { origin, pathname, searchParams } = new URL(address);
    expect(origin).toBe('https://api.stripe.com');
    calls.push({ method, path: pathname, fields: Object.fromEntries(body ?? searchParams), headers });
    const next = answers.shift()!;
    const [status, content] = Array.isArray(next) ? next : [200, next];
    return Response.json(content, { status });
  }));
  return calls;
}
const stripe = () => stripeBilling({ key: 'sk_test_x', secret, appUrl: 'https://app.test' });
const offer = { plan: 'builder', name: 'Constructora', totalCents: 139084 };

test('a checkout is of our customer and our price, and the card is asked for outside of the app', async () => {
  const calls = network({ data: [] }, { id: 'price_1', ...price }, { id: 'cs_1', url: 'https://checkout.stripe.com/c/1' });
  const order = { ...offer, id: 'consent', customerId: 'cus_1', organizationId: 'org', firstChargeAt: iso(end) };
  expect(await stripe().startCheckout(order)).toEqual({ id: 'cs_1', url: 'https://checkout.stripe.com/c/1', subscriptionId: null });
  expect(calls.map(({ method, path }) => `${method} ${path}`)).toEqual(['GET /v1/prices', 'POST /v1/prices', 'POST /v1/checkout/sessions']);
  expect(calls[1]!.fields).toMatchObject({ currency: 'mxn', unit_amount: '139084', 'recurring[interval]': 'month', lookup_key: price.lookup_key });
  expect(calls[2]!.fields).toMatchObject({ mode: 'subscription', customer: 'cus_1', 'line_items[0][price]': 'price_1', 'line_items[0][quantity]': '1', 'subscription_data[metadata][organization_id]': 'org', 'subscription_data[trial_end]': String(end), 'allowed_payment_method_types[0]': 'card', success_url: 'https://app.test/ajustes/plan?pago=listo', cancel_url: 'https://app.test/ajustes/plan?pago=sin-terminar' });
  expect(calls[2]!.headers).toMatchObject({ authorization: 'Bearer sk_test_x', 'idempotency-key': 'checkout:consent', 'stripe-version': '2026-12-16.endive' });
  // The same request twice at once: the provider refuses one while it attends the other.
  const again = network({ data: [{ id: 'price_1', ...price }] }, [409, {}], { id: 'cs_1', url: 'https://checkout.stripe.com/c/1' });
  expect(await stripe().startCheckout(order)).toMatchObject({ id: 'cs_1' });
  expect(again.slice(1).map(({ headers }) => headers['idempotency-key'])).toEqual(['checkout:consent', 'checkout:consent']);
  network({ data: [{ id: 'price_1', ...price, unit_amount: 1 }] });
  await expect(stripe().startCheckout(order)).rejects.toThrow('price');
});

test('a subscription is read with what it means for the company', async () => {
  const read = async (more: object, thePrice?: object) => { network(remote(more, thePrice)); return stripe().read('sub_1'); };
  const paid = { id: 'sub_1', customerId: 'cus_1', organizationId: 'org', plan: 'builder', totalCents: 139084, state: 'paid', startsAt: iso(start), endsAt: iso(end), cancelsAt: null, failedAt: null, endedAt: null, isTrial: false, next: null };
  expect(await read({})).toEqual(paid);
  expect(await read({ status: 'trialing', metadata: { organization_id: 'org', upgrade: 'one' } })).toEqual({ ...paid, isTrial: true, upgradeId: 'one' });
  expect(await read({ cancel_at_period_end: true })).toEqual({ ...paid, cancelsAt: iso(end) });
  expect(await read({ cancel_at: end - 60 })).toEqual({ ...paid, cancelsAt: iso(end - 60) });
  const unpaid = { ...paid, state: 'unpaid', failedAt: iso(start + 3600) };
  expect(await read({ status: 'past_due' })).toEqual(unpaid);
  expect(await read({ status: 'unpaid' })).toEqual(unpaid);
  expect(await read({ status: 'canceled', ended_at: end, cancellation_details: { reason: 'payment_failed' } })).toEqual({ ...unpaid, endedAt: iso(end) });
  expect(await read({ status: 'canceled', ended_at: end, cancellation_details: { reason: 'cancellation_requested' } })).toEqual({ ...paid, state: 'over', endedAt: iso(end) });
  for (const status of ['incomplete', 'incomplete_expired', 'paused']) expect(await read({ status })).toMatchObject({ state: 'pending' });
  // A price that we did not make gives no plan.
  for (const wrong of [{ lookup_key: null }, { unit_amount: 1 }, { currency: 'usd' }, { recurring: { interval: 'year', interval_count: 1 } }]) expect(await read({}, { ...price, ...wrong })).toMatchObject({ plan: null, totalCents: null });
  network([404, {}]);
  expect(await stripe().read('sub_1')).toBeNull();
  network([500, { error: { message: 'secreto' } }]);
  await expect(stripe().read('sub_1')).rejects.toThrow('The billing service answered 500');
  await expect(stripe().read('../customers/cus_1')).rejects.toThrow('id');
});

test('cancelling, going on and paying what is owed', async () => {
  let calls = network(remote(), remote(), remote());
  await stripe().cancel('sub_1', 'period_end');
  await stripe().cancel('sub_1', 'now');
  await stripe().resume('sub_1');
  expect(calls.map(({ method, fields }) => [method, fields])).toEqual([['POST', { cancel_at_period_end: 'true' }], ['DELETE', {}], ['POST', { cancel_at_period_end: 'false' }]]);
  network(remote({ latest_invoice: { ...remote().latest_invoice, status: 'open' } }));
  expect(await stripe().payLink('sub_1')).toBe('https://invoice.stripe.com/i/1');
  network(remote());
  expect(await stripe().payLink('sub_1')).toBeNull();
  // After the last try the new invoices stay as drafts: one is closed, without charging it, so that it has a page.
  const draft = { ...remote().latest_invoice, status: 'draft', hosted_invoice_url: null };
  calls = network(remote({ status: 'unpaid', latest_invoice: draft }), { ...remote().latest_invoice, status: 'open' });
  expect(await stripe().payLink('sub_1')).toBe('https://invoice.stripe.com/i/1');
  expect(calls[1]).toMatchObject({ method: 'POST', path: '/v1/invoices/in_1/finalize', fields: { auto_advance: 'false' } });
  // The one of a new period closes by itself in an hour.
  calls = network(remote({ status: 'past_due', latest_invoice: draft }));
  expect([await stripe().payLink('sub_1'), calls.length]).toEqual([null, 1]);
  network({ status: 'open', subscription: null });
  expect(await stripe().findCheckout('cs_1')).toEqual({ isOpen: true, subscriptionId: null });
  // A checkout that was already paid cannot be dropped: it says of which subscription.
  network([400, {}], { status: 'complete', subscription: 'sub_1' });
  expect(await stripe().dropCheckout('cs_1')).toBe('sub_1');
  network([400, {}], { status: 'expired', subscription: null });
  expect(await stripe().dropCheckout('cs_1')).toBeNull();
});

test('moving a charge neither charges now nor credits anything, and the same move is asked for once', async () => {
  const [waiting, done] = [{ organization_id: 'org', kept_plan: 'company', kept_total: '347884', kept_until: String(end) }, { organization_id: 'org', kept_plan: 'company', kept_total: '347884', kept_until: String(start) }];
  const [to, forgotten] = [String(end + 86_400), { 'metadata[kept_plan]': '', 'metadata[kept_total]': '', 'metadata[kept_until]': '' }];
  // A smaller plan that is waiting waits until the new day. One that already started is not taken back.
  for (const [metadata, kept] of [[waiting, { 'metadata[kept_until]': to }], [done, forgotten], [{ organization_id: 'org' }, forgotten]] as const) {
    const calls = network(remote({ metadata }), [409, {}], remote());
    await stripe().postpone('sub_1', iso(end), iso(end + 86_400));
    expect(calls[1]).toMatchObject({ method: 'POST', path: '/v1/subscriptions/sub_1' });
    for (const { fields, headers } of calls.slice(1)) expect([fields, headers['idempotency-key']]).toEqual([{ trial_end: to, proration_behavior: 'none', ...kept }, `postpone:sub_1:${end}:${to}`]);
  }
  network(remote(), [400, { error: { message: 'secreto' } }]);
  await expect(stripe().postpone('sub_1', iso(end), iso(end + 86_400))).rejects.toThrow('The billing service answered 400');
});

const upgrade = { plan: 'company', name: 'Empresa', totalCents: 347884, id: 'one', customerId: 'cus_1', dueCents: 104400, startsAt: iso(start), endsAt: iso(end) };
const bigger = { id: 'price_2', ...price, lookup_key: 'contrucontrol_company_347884', unit_amount: 347884 };
const none = { data: [] };
/** What the provider answers until it is asked to pay. */
const untilPaid = [{ data: [bigger] }, remote({ default_payment_method: 'pm_1' }), none, none, { id: 'in_9' }, { id: 'ii_1' }, {}];
const bill = (status: string) => ({ status, metadata: { upgrade: 'one', price: 'price_2', subscription: 'sub_1' } });
const asked = (calls: Call[]) => calls.map(({ method, path }) => `${method} ${path.replace('/v1/', '')}`);

test('the difference is an invoice apart, of what was accepted, and the plan is given after it is paid', async () => {
  const calls = network(...untilPaid, {}, bill('paid'), {});
  expect(await stripe().upgrade('sub_1', upgrade)).toBe(true);
  expect(asked(calls.slice(4))).toEqual(['POST invoices', 'POST invoiceitems', 'POST invoices/in_9/finalize', 'POST invoices/in_9/pay', 'GET invoices/in_9', 'POST subscriptions/sub_1']);
  const [made, item, closed, paid, , given] = calls.slice(4) as [Call, Call, Call, Call, Call, Call];
  expect(made.fields).toEqual({ customer: 'cus_1', currency: 'mxn', collection_method: 'charge_automatically', auto_advance: 'false', pending_invoice_items_behavior: 'exclude', default_payment_method: 'pm_1', 'metadata[upgrade]': 'one', 'metadata[subscription]': 'sub_1', 'metadata[price]': 'price_2' });
  expect(item.fields).toMatchObject({ invoice: 'in_9', amount: '104400', currency: 'mxn', 'period[start]': String(start), 'period[end]': String(end) });
  expect(closed.fields).toEqual({ auto_advance: 'false' });
  expect([made, item, closed, paid].map(({ headers }) => headers['idempotency-key'])).toEqual(['upgrade:one', 'upgrade-item:one', 'upgrade-close:one', 'upgrade-pay:one']);
  expect(given.fields).toEqual({ 'items[0][id]': 'si_1', 'items[0][price]': 'price_2', proration_behavior: 'none', 'metadata[upgrade]': 'one', 'metadata[kept_plan]': '', 'metadata[kept_total]': '', 'metadata[kept_until]': '' });
});

test('an upgrade that is not paid is closed and changes nothing, and nobody guesses whether it was', async () => {
  let calls = network(...untilPaid, [402, { error: { code: 'card_declined' } }], bill('open'), {}, bill('void'));
  expect(await stripe().upgrade('sub_1', upgrade)).toBe(false);
  expect(asked(calls).slice(-2)).toEqual(['POST invoices/in_9/void', 'GET invoices/in_9']);
  // It was paid while it was being closed.
  calls = network(...untilPaid, [500, {}], bill('open'), [400, {}], bill('paid'), {});
  expect([await stripe().upgrade('sub_1', upgrade), asked(calls).at(-1)]).toEqual([true, 'POST subscriptions/sub_1']);
  calls = network(...untilPaid, [500, {}], bill('open'), [500, {}], bill('open'));
  await expect(stripe().upgrade('sub_1', upgrade)).rejects.toThrow('not known');
  // The same request after its draft was deleted, or with another card: nothing can be charged with it.
  network(...untilPaid.slice(0, 5), [404, {}], [404, {}]);
  expect(await stripe().upgrade('sub_1', upgrade)).toBeNull();
  calls = network(...untilPaid.slice(0, 4), [400, { error: { type: 'idempotency_error' } }], { data: [{ id: 'in_9', metadata: { upgrade: 'one' } }] }, {}, none);
  expect([await stripe().upgrade('sub_1', upgrade), asked(calls).at(-2)]).toEqual([null, 'POST invoices/in_9/void']);
  for (const wrong of [[[400, {}]], [{ id: 'in_9' }, [500, {}], bill('draft')]] as [number, object][][]) { network(...untilPaid.slice(0, 4), ...wrong); await expect(stripe().upgrade('sub_1', upgrade)).rejects.toThrow('answered'); }
  calls = network({ data: [bigger] }, remote());
  await expect(stripe().upgrade('sub_1', { ...upgrade, dueCents: 999 })).rejects.toThrow('less than');
  expect(asked(calls)).toEqual(['GET prices', 'GET subscriptions/sub_1']);
});

test('without a difference there is no invoice, and a paid upgrade is finished with what its invoice says', async () => {
  let calls = network({ data: [bigger] }, remote(), {});
  expect([await stripe().upgrade('sub_1', { ...upgrade, dueCents: 0 }), asked(calls)]).toEqual([true, ['GET prices', 'GET subscriptions/sub_1', 'POST subscriptions/sub_1']]);
  calls = network(remote(), bill('paid'), {});
  await stripe().finishUpgrade('sub_1', 'in_9');
  expect(calls[2]!.fields).toMatchObject({ 'items[0][price]': 'price_2', 'metadata[upgrade]': 'one' });
  for (const wrong of [bill('void'), { ...bill('paid'), metadata: { ...bill('paid').metadata, subscription: 'sub_2' } }]) { network(remote(), wrong); await expect(stripe().finishUpgrade('sub_1', 'in_9')).rejects.toThrow('not a paid upgrade'); }
  // Those that were left halfway, and not the one that is going on nor the invoices of a month.
  const halfway = [{ id: 'in_1', metadata: { upgrade: 'old' } }, { id: 'in_2', metadata: { upgrade: 'one' } }, { id: 'in_3', metadata: {} }];
  calls = network({ data: halfway }, {}, { data: halfway }, {});
  await stripe().dropUpgrades('cus_1', 'one');
  expect(asked(calls)).toEqual(['GET invoices', 'POST invoices/in_1/void', 'GET invoices', 'DELETE invoices/in_1']);
});

test('a smaller plan is the price of the next charge, and until then the plan is the one that was paid', async () => {
  const smaller = { plan: 'independent', name: 'Independiente', totalCents: 46284 };
  const cheap = { id: 'price_0', ...price, lookup_key: 'contrucontrol_independent_46284', unit_amount: 46284 };
  const kept = { organization_id: 'org', kept_plan: 'builder', kept_total: '139084', kept_until: String(end) };
  const lower = async (now: object, to = smaller, its: object = cheap) => { const calls = network(now, { data: [its] }, {}); await stripe().changeNext('sub_1', to); return calls[2]!.fields; };
  const change = { 'items[0][id]': 'si_1', 'items[0][price]': 'price_0', proration_behavior: 'none' };
  expect(await lower(remote())).toEqual({ ...change, 'metadata[kept_plan]': 'builder', 'metadata[kept_total]': '139084', 'metadata[kept_until]': String(end) });
  // Another one before that day: what was paid is still the first.
  expect(await lower(remote({ metadata: kept }, bigger))).toMatchObject({ 'metadata[kept_plan]': 'builder', 'metadata[kept_total]': '139084' });
  // Taking it back leaves nothing of it.
  const clean = { 'metadata[kept_plan]': '', 'metadata[kept_total]': '', 'metadata[kept_until]': '' };
  expect(await lower(remote({ metadata: kept }, cheap), offer, { id: 'price_1', ...price })).toEqual({ ...change, 'items[0][price]': 'price_1', ...clean });
  const read = async (metadata: object) => { network(remote({ metadata }, cheap)); return stripe().read('sub_1'); };
  expect(await read(kept)).toMatchObject({ plan: 'builder', totalCents: 139084, next: { plan: 'independent', totalCents: 46284 } });
  // The next month started, or nothing was kept.
  for (const metadata of [{ ...kept, kept_until: String(start) }, { organization_id: 'org', kept_until: String(end) }]) expect(await read(metadata)).toMatchObject({ plan: 'independent', totalCents: 46284, next: null });
});

test('the subscriptions of a customer are those that did not end, and those of a company are all', async () => {
  const data = ['active', 'trialing', 'past_due', 'unpaid', 'paused', 'incomplete', 'incomplete_expired'].map((status) => ({ id: `sub_${status}`, status }));
  let calls = network({ data, has_more: false });
  expect(await stripe().aliveOf('cus_1')).toEqual(data.slice(0, -1).map(({ id }) => id));
  expect(calls[0]).toMatchObject({ method: 'GET', path: '/v1/subscriptions', fields: { customer: 'cus_1', limit: '100' } });
  calls = network({ data: [{ id: 'sub_1', status: 'canceled' }], has_more: false });
  expect(await stripe().madeFor('org')).toEqual(['sub_1']);
  expect(calls[0]).toMatchObject({ method: 'GET', path: '/v1/subscriptions/search', fields: { query: "metadata['organization_id']:'org'" } });
  network({ data, has_more: true });
  await expect(stripe().aliveOf('cus_1')).rejects.toThrow('too many');
});

test('only what was charged is a payment', async () => {
  const invoice = { id: 'in_1', amount_paid: 139084, currency: 'mxn', parent: { subscription_details: { subscription: 'sub_1' } }, status_transitions: { paid_at: start + 60 }, lines: { data: [{ period: { start, end } }] } };
  const upgrade = { ...invoice, id: 'in_2', amount_paid: 50000, parent: null, metadata: { upgrade: 'one', subscription: 'sub_1' } };
  const calls = network({ data: [upgrade, { ...upgrade, id: 'in_3', metadata: { upgrade: 'two', subscription: 'sub_2' } }, { ...invoice, id: 'in_4', parent: { subscription_details: { subscription: 'sub_2' } } }, { ...upgrade, id: 'in_5', metadata: {} }, invoice, { ...invoice, id: 'in_0', amount_paid: 0 }] });
  const common = { paidAt: iso(start + 60), startsAt: iso(start), endsAt: iso(end) };
  expect(await stripe().payments({ id: 'sub_1', customerId: 'cus_1' })).toEqual([{ id: 'in_2', totalCents: 50000, ...common, upgradeId: 'one' }, { id: 'in_1', totalCents: 139084, paidAt: iso(start + 60), startsAt: iso(start), endsAt: iso(end) }]);
  expect(calls[0]!.fields).toMatchObject({ customer: 'cus_1', status: 'paid' });
});

test('a notice only says which subscription to look at', () => {
  const read = (event: unknown) => { const body = JSON.stringify(event); return stripe().readNotice(bytes(body), signNotice(body, secret, now), now); };
  const event = (object: object) => ({ id: 'evt_1', type: 'x', data: { object } });
  expect(read(event({ object: 'subscription', id: 'sub_1' }))).toEqual({ id: 'evt_1', subscriptionId: 'sub_1' });
  expect(read(event({ object: 'checkout.session', subscription: 'sub_1' }))).toEqual({ id: 'evt_1', subscriptionId: 'sub_1' });
  expect(read(event({ object: 'invoice', parent: { subscription_details: { subscription: 'sub_1' } } }))).toEqual({ id: 'evt_1', subscriptionId: 'sub_1' });
  expect(read(event({ object: 'invoice', parent: null, metadata: { upgrade: 'one', subscription: 'sub_1' } }))).toEqual({ id: 'evt_1', subscriptionId: 'sub_1' });
  for (const object of [{ object: 'invoice', parent: null }, { object: 'customer', id: 'cus_1' }, { object: 'subscription', id: '../x' }]) expect(read(event(object))).toEqual({ id: 'evt_1', subscriptionId: null });
  for (const wrong of [null, 'x', { id: 'evt_1' }, { ...event({}), id: 'x' }]) expect(read(wrong)).toBeUndefined();
  expect(stripe().readNotice(bytes('{}'), 't=1,v1=00', now)).toBeUndefined();
});

test('there is no billing without both keys, and the fake one is only for tests', () => {
  const valid = { DATABASE_URL: 'postgresql://cc_app:x@localhost:5432/app', APP_URL: 'https://localhost', BETTER_AUTH_SECRET: 'x'.repeat(32) };
  const keys = { BILLING_SECRET_KEY: 'sk_test_x', BILLING_WEBHOOK_SECRET: 'whsec_x' };
  expect(parseEnv({ ...valid, ...keys })).toMatchObject(keys);
  expect(parseEnv({ ...valid, BILLING_SECRET_KEY: '', BILLING_WEBHOOK_SECRET: '' })).toMatchObject(valid);
  for (const wrong of [{ BILLING_WEBHOOK_SECRET: '' }, { BILLING_SECRET_KEY: '' }, { BILLING_SECRET_KEY: 'pk_test_x' }, { BILLING_SECRET_KEY: 'fake' }]) expect(() => parseEnv({ ...valid, ...keys, ...wrong })).toThrow(/BILLING/);
  expect(parseEnv({ ...valid, ...keys, BILLING_SECRET_KEY: 'fake', DEMO_DATA: 'yes' })).toMatchObject({ DEMO_DATA: 'yes' });
  const chosen = (key: string, demo = '') => { vi.stubEnv('BILLING_SECRET_KEY', key); vi.stubEnv('BILLING_WEBHOOK_SECRET', key && 'whsec_x'); vi.stubEnv('DEMO_DATA', demo); return billingProvider() !== undefined; };
  expect([chosen(''), chosen('sk_test_x'), chosen('fake'), chosen('fake', 'yes')]).toEqual([false, true, false, true]);
});
