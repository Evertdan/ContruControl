/** What is sold: the name of the plan, and what is charged each month with VAT. */
export type Offer = { plan: string; name: string; totalCents: number };
/** `id` is the one of the consent: the same one gives the same checkout. Without `firstChargeAt`, it charges when it is hired. */
export type CheckoutOrder = Offer & { id: string; customerId: string; organizationId: string; firstChargeAt: string | null };
/** `subscriptionId` only comes when it was paid at once, as the fake one does. */
export type Checkout = { id: string; url: string; subscriptionId: string | null };
/**
 * A subscription as it is now at the provider. `pending` was never paid. With `unpaid`, the period that started was not paid.
 * `over` ended because somebody asked; `unpaid` with `endedAt`, because it was never paid. `plan` and `totalCents`, what it charges each
 * month with VAT, are null if we did not make its price.
 */
export type RemoteSubscription = {
  id: string; customerId: string; organizationId: string | null; plan: string | null; totalCents: number | null; state: 'pending' | 'paid' | 'unpaid' | 'over';
  startsAt: string; endsAt: string; cancelsAt: string | null; failedAt: string | null; endedAt: string | null;
};
export type RemotePayment = { id: string; totalCents: number; paidAt: string; startsAt: string; endsAt: string };
export type Notice = { id: string; subscriptionId: string | null };

/** Who charges the plans. It asks for the cards and keeps them: the app never sees one. */
export type BillingProvider = {
  createCustomer(organizationId: string): Promise<string>;
  startCheckout(order: CheckoutOrder): Promise<Checkout>;
  /** Whether it can still be paid, and which subscription it started. */
  findCheckout(id: string): Promise<{ isOpen: boolean; subscriptionId: string | null }>;
  /** Nobody can pay it any more. If it was already paid, it answers which subscription it started. */
  dropCheckout(id: string): Promise<string | null>;
  cancel(subscriptionId: string, when: 'period_end' | 'now'): Promise<void>;
  resume(subscriptionId: string): Promise<void>;
  /** The next charge comes at `to` and not at `from`, and the later ones follow it. Nothing is charged now, nor for the days between. */
  postpone(subscriptionId: string, from: string, to: string): Promise<void>;
  /** Where to pay what is owed, or null if nothing is. */
  payLink(subscriptionId: string): Promise<string | null>;
  read(subscriptionId: string): Promise<RemoteSubscription | null>;
  /** Every subscription of this customer that did not end, also those that we did not save. */
  aliveOf(customerId: string): Promise<string[]>;
  /** Every subscription hired for this company, ended or not. The newest can take a while to appear. */
  madeFor(organizationId: string): Promise<string[]>;
  payments(subscriptionId: string): Promise<RemotePayment[]>;
  /** Nothing if the provider did not send it, or not now. The rest of a notice is never used: it can be old. */
  readNotice(body: Uint8Array, signature: string | null, now: Date): Notice | undefined;
};
