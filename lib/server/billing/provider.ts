/** What is sold: the name of the plan, and what is charged each month with VAT. */
export type Offer = { plan: string; name: string; totalCents: number };
/** `id` is the one of the consent: the same one gives the same checkout. Without `firstChargeAt`, it charges when it is hired. */
export type CheckoutOrder = Offer & { id: string; customerId: string; organizationId: string; firstChargeAt: string | null };
/** A bigger plan. `dueCents` is charged at once, with VAT, for the days of `startsAt` to `endsAt`; zero charges nothing. `id` is the one of the consent. */
export type Upgrade = Offer & { id: string; customerId: string; dueCents: number; startsAt: string; endsAt: string };
/** `subscriptionId` only comes when it was paid at once, as the fake one does. */
export type Checkout = { id: string; url: string; subscriptionId: string | null };
/**
 * A subscription as it is now at the provider. `pending` was never paid. With `unpaid`, the period that started was not paid.
 * `over` ended because somebody asked; `unpaid` with `endedAt`, because it was never paid. `plan` and `totalCents`, what it charges each
 * month with VAT, are null if we did not make its price. With `isTrial`, its next charge is the end of a trial or was postponed.
 * `upgradeId` is the last upgrade that it has. `next` is a smaller plan that starts with the next charge: until then, `plan` is the one that was paid.
 */
export type RemoteSubscription = {
  id: string; customerId: string; organizationId: string | null; plan: string | null; totalCents: number | null; state: 'pending' | 'paid' | 'unpaid' | 'over';
  startsAt: string; endsAt: string; cancelsAt: string | null; failedAt: string | null; endedAt: string | null; isTrial?: boolean; upgradeId?: string; next?: { plan: string; totalCents: number } | null;
};
/** With `upgradeId`, it is not of a month: it is the difference of that upgrade. */
export type RemotePayment = { id: string; totalCents: number; paidAt: string; startsAt: string; endsAt: string; upgradeId?: string };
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
  /** Charges the difference and, only once it is paid, gives the plan. The same `id` charges once. False if it was not paid: nothing changed and nothing is owed. Null if this `id` can no longer be charged: another one can. */
  upgrade(subscriptionId: string, order: Upgrade): Promise<boolean | null>;
  /** The next charges are of this plan, and it starts with the first of them. Nothing is charged nor given back now. With the plan that was paid, a smaller one is taken back. */
  changeNext(subscriptionId: string, next: Offer): Promise<void>;
  /** Gives the plan of an upgrade that was already paid, if the answer was lost in between. */
  finishUpgrade(subscriptionId: string, paymentId: string): Promise<void>;
  /** Nobody can pay any more the upgrades of this customer that were left halfway, except `id`. */
  dropUpgrades(customerId: string, id?: string): Promise<void>;
  /** Where to pay what is owed, or null if nothing is. */
  payLink(subscriptionId: string): Promise<string | null>;
  read(subscriptionId: string): Promise<RemoteSubscription | null>;
  /** Every subscription of this customer that did not end, also those that we did not save. */
  aliveOf(customerId: string): Promise<string[]>;
  /** Every subscription hired for this company, ended or not. The newest can take a while to appear. */
  madeFor(organizationId: string): Promise<string[]>;
  /** The latest first. */
  payments(subscription: Pick<RemoteSubscription, 'id' | 'customerId'>): Promise<RemotePayment[]>;
  /** Nothing if the provider did not send it, or not now. The rest of a notice is never used: it can be old. */
  readNotice(body: Uint8Array, signature: string | null, now: Date): Notice | undefined;
};
