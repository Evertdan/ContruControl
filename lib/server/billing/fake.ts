import { randomUUID } from 'node:crypto';
import { readNotice } from './notice';
import type { BillingProvider, CheckoutOrder, RemotePayment, RemoteSubscription } from './provider';

const MONTH = 30 * 24 * 60 * 60 * 1000;
const newId = (kind: string) => `${kind}_${randomUUID().replaceAll('-', '')}`;
type FakeCheckout = { id: string; order: CheckoutOrder; status: 'open' | 'expired' | 'complete'; subscriptionId: string | null };

/**
 * A provider without cards or network. In the laboratory, `isInstant` pays at once; the tests pay with `pay` and change
 * `subscriptions` to say what happened. It lives in memory: a restart forgets it, and the company keeps what it had.
 */
export function fakeBilling({ secret, appUrl, isInstant = false }: { secret: string; appUrl: string; isInstant?: boolean }) {
  const [customers, checkouts, subscriptions, paid] = [new Map<string, string>(), new Map<string, FakeCheckout>(), new Map<string, RemoteSubscription>(), new Map<string, RemotePayment[]>()];
  const must = (id: string) => subscriptions.get(id) ?? (() => { throw new Error('The billing service does not have this subscription'); })();
  const change = (id: string, more: Partial<RemoteSubscription>) => void subscriptions.set(id, { ...must(id), ...more });
  /** One more charge, of the period that is open. */
  function charge(id: string, totalCents: number) {
    const { startsAt, endsAt } = must(id);
    paid.set(id, [{ id: newId('in'), totalCents, paidAt: new Date().toISOString(), startsAt, endsAt }, ...(paid.get(id) ?? [])]);
  }
  function pay(checkoutId: string): string {
    const checkout = checkouts.get(checkoutId)!;
    if (checkout.status !== 'open') throw new Error('The checkout is not open');
    const { customerId, organizationId, plan, firstChargeAt, totalCents } = checkout.order;
    const id = newId('sub');
    subscriptions.set(id, { id, customerId, organizationId, plan, totalCents, state: 'paid', startsAt: new Date().toISOString(), endsAt: firstChargeAt ?? new Date(Date.now() + MONTH).toISOString(), cancelsAt: null, failedAt: null, endedAt: null });
    if (!firstChargeAt) charge(id, totalCents);
    Object.assign(checkout, { status: 'complete', subscriptionId: id });
    return id;
  }
  const provider: BillingProvider = {
    async createCustomer(organizationId) {
      if (!customers.has(organizationId)) customers.set(organizationId, newId('cus'));
      return customers.get(organizationId)!;
    },
    async startCheckout(order) {
      const checkout = [...checkouts.values()].find((one) => one.order.id === order.id) ?? { id: newId('cs'), order, status: 'open' as const, subscriptionId: null };
      checkouts.set(checkout.id, checkout);
      if (isInstant && checkout.status === 'open') pay(checkout.id);
      return { id: checkout.id, url: isInstant ? `${appUrl}/ajustes/plan?pago=listo` : `https://checkout.example.test/${checkout.id}`, subscriptionId: isInstant ? checkout.subscriptionId : null };
    },
    findCheckout: async (id) => ({ isOpen: checkouts.get(id)?.status === 'open', subscriptionId: checkouts.get(id)?.subscriptionId ?? null }),
    async dropCheckout(id) {
      const checkout = checkouts.get(id);
      if (checkout?.status === 'open') checkout.status = 'expired';
      return checkout?.subscriptionId ?? null;
    },
    cancel: async (id, when) => change(id, when === 'now' ? { state: 'over', endedAt: new Date().toISOString() } : { cancelsAt: must(id).endsAt }),
    resume: async (id) => change(id, { cancelsAt: null }),
    postpone: async (id, _from, to) => change(id, { endsAt: to }),
    payLink: async (id) => (must(id).state === 'unpaid' ? `https://invoice.example.test/${id}` : null),
    read: async (id) => subscriptions.get(id) ?? null,
    aliveOf: async (customerId) => [...subscriptions.values()].filter((one) => one.customerId === customerId && !one.endedAt).map(({ id }) => id),
    madeFor: async (organizationId) => [...subscriptions.values()].filter((one) => one.organizationId === organizationId).map(({ id }) => id),
    payments: async (id) => paid.get(id) ?? [],
    readNotice: (body, signature, now) => readNotice(body, signature, secret, now),
  };
  return { ...provider, checkouts, subscriptions, change, charge, pay };
}
export type FakeBilling = ReturnType<typeof fakeBilling>;
