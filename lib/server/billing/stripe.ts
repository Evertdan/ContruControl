import { setTimeout } from 'node:timers/promises';
import { z } from 'zod';
import { readNotice } from './notice';
import type { BillingProvider, Offer, RemoteSubscription, Upgrade } from './provider';

// https://docs.stripe.com/api: read on 31 December 2026. The version is fixed, so an update of the account changes nothing here.
const version = '2026-12-16.endive';
const moment = z.number().transform((seconds) => new Date(seconds * 1000).toISOString());
const price = z.object({ lookup_key: z.string().nullable(), unit_amount: z.number().nullable(), currency: z.string(), recurring: z.object({ interval: z.string(), interval_count: z.number() }).nullable() });
const latestInvoice = z.object({ id: z.string(), status: z.string().nullable(), hosted_invoice_url: z.string().nullish(), status_transitions: z.object({ finalized_at: moment.nullable() }) });
const subscription = z.object({
  id: z.string(), customer: z.string(), status: z.string(), metadata: z.record(z.string(), z.string()), cancel_at_period_end: z.boolean(), cancel_at: moment.nullable(), ended_at: moment.nullable(),
  cancellation_details: z.object({ reason: z.string().nullable() }).nullable(),
  items: z.object({ data: z.array(z.object({ id: z.string(), current_period_start: moment, current_period_end: moment, price })).min(1) }),
  latest_invoice: latestInvoice.nullable(), default_payment_method: z.string().nullish(),
});
const invoices = z.object({ data: z.array(z.object({
  id: z.string(), amount_paid: z.number(), currency: z.string(), metadata: z.record(z.string(), z.string()).nullish(), parent: z.object({ subscription_details: z.object({ subscription: z.string() }).nullish() }).nullish(),
  status_transitions: z.object({ paid_at: moment.nullable() }), lines: z.object({ data: z.array(z.object({ period: z.object({ start: moment, end: moment }) })) }),
})) });
const upgradeInvoice = z.object({ status: z.string(), metadata: z.object({ upgrade: z.string(), price: z.string(), subscription: z.string() }) });

/** Less than 10 pesos cannot be charged, and would be left as owed: https://docs.stripe.com/currencies#minimum-and-maximum-charge-amounts. */
const leastCents = 1000;

type Price = z.infer<typeof price>;
/** It says the plan and the amount: another amount is another price, and who already pays keeps theirs. */
const keyOf = ({ plan, totalCents }: Offer) => `contrucontrol_${plan}_${totalCents}`;
function planOf({ lookup_key, unit_amount, currency, recurring }: Price): string | null {
  const [, plan, amount] = /^contrucontrol_([a-z]+)_(\d+)$/.exec(lookup_key ?? '') ?? [];
  return plan && Number(amount) === unit_amount && currency === 'mxn' && recurring?.interval === 'month' && recurring.interval_count === 1 ? plan : null;
}

/**
 * The plan that was paid, and the one of the next charge if it is another. The price of Stripe is already the next one, because changing it without
 * prorations only matters to the next invoice: https://docs.stripe.com/api/subscriptions/update. What was paid is kept in the same request, until
 * the month changes. A schedule (https://docs.stripe.com/billing/subscriptions/subscription-schedules) would overwrite a charge that is postponed.
 */
function planNow({ items: { data }, metadata: { kept_plan, kept_total, kept_until } }: z.infer<typeof subscription>) {
  const [{ price, current_period_start }] = data as [(typeof data)[number]];
  const plan = data.length === 1 ? planOf(price) : null;
  if (plan === null) return { plan, totalCents: null, next: null };
  const now = { plan, totalCents: price.unit_amount! };
  const isKept = kept_plan && kept_total && Date.parse(current_period_start) < Number(kept_until) * 1000;
  return isKept ? { plan: kept_plan, totalCents: Number(kept_total), next: now } : { ...now, next: null };
}

function stateOf(status: string, reason: string | undefined | null): RemoteSubscription['state'] {
  if (status === 'active' || status === 'trialing') return 'paid';
  if (status === 'past_due' || status === 'unpaid') return 'unpaid';
  if (status === 'canceled') return reason === 'payment_failed' ? 'unpaid' : 'over';
  return 'pending';
}

/** Stripe by HTTPS, without its library. An error never says what was sent nor what came back. */
export function stripeBilling({ key, secret, appUrl }: { key: string; secret: string; appUrl: string }): BillingProvider {
  async function ask(method: 'GET' | 'POST' | 'DELETE', path: string, fields: Record<string, string | number> = {}, once?: string): Promise<{ status: number; body: unknown }> {
    const content = new URLSearchParams(Object.entries(fields).map(([name, value]) => [name, String(value)]));
    const send = () => fetch(`https://api.stripe.com/v1/${path}${method === 'GET' ? `?${content}` : ''}`, {
      method, redirect: 'error', signal: AbortSignal.timeout(10_000), ...(method !== 'GET' && { body: content }),
      headers: { authorization: `Bearer ${key}`, 'stripe-version': version, ...(once && { 'idempotency-key': once }) },
    });
    let response = await send();
    // The same request is being attended: when it ends, this one gets its answer.
    for (let wait = 250; once && response.status === 409 && wait <= 2000; wait *= 2) { await setTimeout(wait); response = await send(); }
    return { status: response.status, body: await response.json() };
  }
  async function must(...asked: Parameters<typeof ask>): Promise<unknown> {
    const { status, body } = await ask(...asked);
    if (status !== 200) throw new Error(`The billing service answered ${status}`);
    return body;
  }
  /** The ids go in the address, so nothing else can. */
  const at = (kind: 'subscriptions' | 'checkout/sessions' | 'invoices', id: string) => {
    if (!/^(sub|cs|in)_\w+$/.test(id)) throw new Error('This is not an id of the billing service');
    return `${kind}/${id}`;
  };
  const find = async (id: string) => {
    const { status, body } = await ask('GET', at('subscriptions', id), { 'expand[]': 'latest_invoice' });
    if (status === 404) return null;
    if (status !== 200) throw new Error(`The billing service answered ${status}`);
    return subscription.parse(body);
  };
  /** Fails instead of leaving one out: nobody has this many. */
  async function list(path: string, fields: Record<string, string>): Promise<{ id: string; status: string }[]> {
    const { data, has_more } = z.object({ data: z.array(z.object({ id: z.string(), status: z.string() })), has_more: z.boolean() }).parse(await must('GET', path, { ...fields, limit: 100 }));
    if (has_more) throw new Error('A customer has too many subscriptions');
    return data;
  }
  async function findCheckout(id: string) {
    const { status, subscription: subscriptionId } = z.object({ status: z.string(), subscription: z.string().nullable() }).parse(await must('GET', at('checkout/sessions', id)));
    return { isOpen: status === 'open', subscriptionId };
  }
  /** The prices are made the first time that they are needed, so there is nothing to copy by hand to the account. */
  async function priceId(offer: Offer): Promise<string> {
    const list = z.object({ data: z.array(price.extend({ id: z.string() })) }).parse(await must('GET', 'prices', { 'lookup_keys[]': keyOf(offer), active: 'true' }));
    if (list.data[0]) {
      if (planOf(list.data[0]) !== offer.plan) throw new Error('The price of the billing service is not ours');
      return list.data[0].id;
    }
    const made = await must('POST', 'prices', { currency: 'mxn', unit_amount: offer.totalCents, 'recurring[interval]': 'month', lookup_key: keyOf(offer), tax_behavior: 'inclusive', 'product_data[name]': `ContruControl ${offer.name}, IVA incluido` }, `price:${keyOf(offer)}`);
    return z.object({ id: z.string() }).parse(made).id;
  }

  const seconds = (moment: string) => Math.floor(Date.parse(moment) / 1000);

  /** The price changes now without charging nor crediting anything, and the next invoices are of it: https://docs.stripe.com/api/subscriptions/update. */
  const give = async ({ id, items }: z.infer<typeof subscription>, price: string, more: Record<string, string | number>) => void (await must('POST', at('subscriptions', id), {
    'items[0][id]': items.data[0]!.id, 'items[0][price]': price, proration_behavior: 'none', ...more,
  }));
  const forget = { 'metadata[kept_plan]': '', 'metadata[kept_total]': '', 'metadata[kept_until]': '' };
  const readUpgrade = async (id: string) => upgradeInvoice.parse(await must('GET', at('invoices', id)));
  async function dropUpgrades(customer: string, except?: string) {
    for (const status of ['open', 'draft']) {
      const { data } = z.object({ data: z.array(z.object({ id: z.string(), metadata: z.record(z.string(), z.string()).nullish() })) }).parse(await must('GET', 'invoices', { customer, status, limit: 100 }));
      for (const { id, metadata } of data) if (metadata?.upgrade && metadata.upgrade !== except) await (status === 'open' ? must('POST', `${at('invoices', id)}/void`) : must('DELETE', at('invoices', id)));
    }
  }
  /**
   * An invoice apart, read on 1 January 2027. The prorations of Stripe (https://docs.stripe.com/billing/subscriptions/prorations) are zero while it is
   * `trialing`, as after postponing a charge, and its pending updates (https://docs.stripe.com/billing/subscriptions/pending-updates) depend on them. An
   * invoice of the subscription that is not paid could leave it `past_due` (https://docs.stripe.com/billing/subscriptions/webhooks). This one does not
   * touch it, charges exactly what was accepted and is never tried again: without `auto_advance`, only we ask for it to be paid.
   */
  async function takeDifference({ id: subscriptionId, default_payment_method }: z.infer<typeof subscription>, price: string, { id, customerId, name, dueCents, startsAt, endsAt }: Upgrade): Promise<boolean | null> {
    if (dueCents < leastCents) throw new Error('The difference is less than what can be charged');
    await dropUpgrades(customerId, id);
    const made = await ask('POST', 'invoices', {
      customer: customerId, currency: 'mxn', collection_method: 'charge_automatically', auto_advance: 'false', pending_invoice_items_behavior: 'exclude', ...(default_payment_method && { default_payment_method }),
      'metadata[upgrade]': id, 'metadata[subscription]': subscriptionId, 'metadata[price]': price,
    }, `upgrade:${id}`);
    // The card is another one since the first time that this was asked for: https://docs.stripe.com/api/errors. What that time left is closed.
    if (z.object({ error: z.object({ type: z.literal('idempotency_error') }) }).safeParse(made.body).success) return dropUpgrades(customerId).then(() => null);
    if (made.status !== 200) throw new Error(`The billing service answered ${made.status}`);
    const { id: invoiceId } = z.object({ id: z.string() }).parse(made.body);
    const invoice = at('invoices', invoiceId);
    try {
      await must('POST', 'invoiceitems', { customer: customerId, invoice: invoiceId, amount: dueCents, currency: 'mxn', description: `Cambio al plan ${name} por los días que faltan, IVA incluido`, 'period[start]': seconds(startsAt), 'period[end]': seconds(endsAt) }, `upgrade-item:${id}`);
      await must('POST', `${invoice}/finalize`, { auto_advance: 'false' }, `upgrade-close:${id}`);
    } catch (error) {
      if ((await ask('GET', invoice)).status === 404) return null; // its draft was deleted, and the same request would only give that one
      throw error;
    }
    await ask('POST', `${invoice}/pay`, {}, `upgrade-pay:${id}`).catch(() => undefined); // whatever it answers, the invoice says it
    if ((await readUpgrade(invoiceId)).status === 'paid') return true;
    await ask('POST', `${invoice}/void`); // a refused card, or a bank that wants to ask: neither is waited for
    const { status } = await readUpgrade(invoiceId);
    if (status !== 'paid' && status !== 'void') throw new Error('It is not known whether an upgrade was paid');
    return status === 'paid';
  }

  return {
    createCustomer: async (organizationId) => z.object({ id: z.string() }).parse(await must('POST', 'customers', { 'metadata[organization_id]': organizationId }, `customer:${organizationId}`)).id,
    async startCheckout({ id, customerId, organizationId, firstChargeAt, ...offer }) {
      const made = await must('POST', 'checkout/sessions', {
        mode: 'subscription', customer: customerId, client_reference_id: id, locale: 'es-419', 'allowed_payment_method_types[0]': 'card',
        'line_items[0][price]': await priceId(offer), 'line_items[0][quantity]': 1, 'subscription_data[metadata][organization_id]': organizationId,
        ...(firstChargeAt && { 'subscription_data[trial_end]': Math.floor(Date.parse(firstChargeAt) / 1000) }),
        success_url: `${appUrl}/ajustes/plan?pago=listo`, cancel_url: `${appUrl}/ajustes/plan?pago=sin-terminar`,
      }, `checkout:${id}`);
      return { ...z.object({ id: z.string(), url: z.url({ protocol: /^https$/ }) }).parse(made), subscriptionId: null };
    },
    findCheckout,
    async dropCheckout(id) {
      if ((await ask('POST', `${at('checkout/sessions', id)}/expire`)).status === 200) return null;
      const { isOpen, subscriptionId } = await findCheckout(id);
      if (isOpen) throw new Error('The checkout is still open');
      return subscriptionId;
    },
    cancel: async (id, when) => void (await (when === 'now' ? must('DELETE', at('subscriptions', id)) : must('POST', at('subscriptions', id), { cancel_at_period_end: 'true' }))),
    resume: async (id) => void (await must('POST', at('subscriptions', id), { cancel_at_period_end: 'false' })),
    // https://docs.stripe.com/billing/subscriptions/billing-cycle#changing, read on 1 January 2027: the charge and its cycle move to the end
    // of this trial, and without prorations the days between are free. Meanwhile it is `trialing`, as when it is hired during the trial.
    async postpone(id, from, to) {
      const [before, after] = [from, to].map((moment) => Math.floor(Date.parse(moment) / 1000));
      const found = await find(id);
      if (!found) throw new Error('The billing service does not have this subscription');
      // Only a smaller plan that still waits has a day to move: one that started must not give back the plan that it replaced.
      const kept = planNow(found).next ? { 'metadata[kept_until]': after! } : forget;
      await must('POST', at('subscriptions', id), { trial_end: after!, proration_behavior: 'none', ...kept }, `postpone:${id}:${before}:${after}`);
    },
    async upgrade(id, order) {
      const price = await priceId(order);
      const found = await find(id);
      if (!found) throw new Error('The billing service does not have this subscription');
      const isPaid = order.dueCents === 0 || (await takeDifference(found, price, order));
      if (!isPaid) return isPaid;
      await give(found, price, { 'metadata[upgrade]': order.id, ...forget });
      return true;
    },
    async changeNext(id, next) {
      const found = await find(id);
      const { plan, totalCents } = (found && planNow(found)) ?? {};
      if (!found || !plan || !totalCents) throw new Error('The plan of this subscription is not known');
      const kept = { 'metadata[kept_plan]': plan, 'metadata[kept_total]': totalCents, 'metadata[kept_until]': seconds(found.items.data[0]!.current_period_end) };
      await give(found, await priceId(next), next.plan === plan ? forget : kept);
    },
    async finishUpgrade(id, paymentId) {
      const [found, { status, metadata }] = [await find(id), await readUpgrade(paymentId)];
      if (!found || status !== 'paid' || metadata.subscription !== id) throw new Error('This is not a paid upgrade of this subscription');
      await give(found, metadata.price, { 'metadata[upgrade]': metadata.upgrade, ...forget });
    },
    dropUpgrades,
    async payLink(id) {
      const found = await find(id);
      let invoice = found?.latest_invoice;
      // An `unpaid` subscription leaves its new invoices as drafts, that have no page. Closed without charging it, this one has it.
      if (found?.status === 'unpaid' && invoice?.status === 'draft') invoice = latestInvoice.parse(await must('POST', `${at('invoices', invoice.id)}/finalize`, { auto_advance: 'false' }));
      return (invoice?.status === 'open' && invoice.hosted_invoice_url) || null;
    },
    async read(id) {
      const found = await find(id);
      if (!found) return null;
      const { items: { data: [item] }, latest_invoice, cancellation_details, status } = found;
      const { current_period_start: startsAt, current_period_end: endsAt } = item!;
      const state = stateOf(status, cancellation_details?.reason);
      return {
        id: found.id, customerId: found.customer, organizationId: found.metadata.organization_id ?? null, ...planNow(found), state, startsAt, endsAt,
        cancelsAt: found.cancel_at ?? (found.cancel_at_period_end && status !== 'canceled' ? endsAt : null), endedAt: found.ended_at,
        // The first attempt to charge is made when the invoice is closed.
        failedAt: state === 'unpaid' ? (latest_invoice?.status_transitions.finalized_at ?? startsAt) : null,
        isTrial: status === 'trialing', upgradeId: found.metadata.upgrade,
      };
    },
    // The list has all that were not cancelled. One whose first payment expired is over too.
    aliveOf: async (customer) => (await list('subscriptions', { customer })).filter(({ status }) => status !== 'canceled' && status !== 'incomplete_expired').map(({ id }) => id),
    madeFor: async (organizationId) => (await list('subscriptions/search', { query: `metadata['organization_id']:'${organizationId}'` })).map(({ id }) => id),
    // Of the customer, because the one of an upgrade is not of the subscription.
    async payments({ id, customerId }) {
      const { data } = invoices.parse(await must('GET', 'invoices', { customer: customerId, status: 'paid', limit: 50 }));
      return data.flatMap(({ id: invoice, amount_paid, currency, status_transitions: { paid_at }, lines: { data: [line] }, metadata, parent }) =>
        (parent?.subscription_details?.subscription ?? (metadata?.upgrade && metadata.subscription)) === id && amount_paid > 0 && currency === 'mxn' && paid_at && line ? [{ id: invoice, totalCents: amount_paid, paidAt: paid_at, startsAt: line.period.start, endsAt: line.period.end, upgradeId: metadata?.upgrade }] : []);
    },
    readNotice: (body, signature, now) => readNotice(body, signature, secret, now),
  };
}
