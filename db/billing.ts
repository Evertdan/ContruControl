import { sql, type SQL } from 'drizzle-orm';
import type { Database } from './client';
import type { SubscriptionStatus } from './subscriptions';
import type { Transaction } from './tenant';

const instant = (value: SQL) => sql`to_char(${value} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')`;
/** The subscription with what ties it to the provider. None of this leaves the server. */
export type BillingAccount = {
  plan: 'trial' | 'independent' | 'builder' | 'company'; status: SubscriptionStatus; trial_ends_at: string | null; current_period_ends_at: string | null; grace_ends_at: string | null;
  customer_id: string | null; subscription_id: string | null; checkout_id: string | null; checkout_url: string | null; checkout_consent_id: string | null; turn: number;
};
export async function findAccount(tx: Transaction, organizationId: string, lock = false): Promise<BillingAccount | undefined> {
  const { rows } = await tx.execute<BillingAccount>(sql`
    select plan, status, ${instant(sql`trial_ends_at`)} as trial_ends_at, ${instant(sql`current_period_ends_at`)} as current_period_ends_at, ${instant(sql`grace_ends_at`)} as grace_ends_at,
      provider_customer_id as customer_id, provider_subscription_id as subscription_id, provider_checkout_id as checkout_id, provider_checkout_url as checkout_url, checkout_consent_id, provider_turn::float8 as turn
    from subscriptions where organization_id = ${organizationId} ${lock ? sql`for update` : sql``}`);
  return rows[0];
}
/** It waits for whoever is changing it. */
export const lockAccount = (tx: Transaction, organizationId: string) => findAccount(tx, organizationId, true);

/** Larger than any other given before. */
export async function nextTurn(db: Database): Promise<number> {
  const { rows } = await db.execute<{ turn: number }>(sql`select nextval('billing_turns')::float8 as turn`);
  return rows[0]!.turn;
}
/** With the row locked: whoever asked the provider before this moment may have an older answer. */
export const markRead = async (tx: Transaction, organizationId: string): Promise<void> => void (await tx.execute(sql`update subscriptions set provider_turn = nextval('billing_turns') where organization_id = ${organizationId}`));

export async function isNoticeKnown(db: Database, id: string): Promise<boolean> {
  return (await db.execute(sql`select 1 from webhook_events where provider = 'billing' and event_id = ${id}`)).rows.length > 0;
}
/** False if another request already attended it; if one is doing it now, it waits to know. */
export async function takeNotice(tx: Pick<Database, 'execute'>, id: string): Promise<boolean> {
  return (await tx.execute(sql`insert into webhook_events (provider, event_id, processed_at) values ('billing', ${id}, now()) on conflict do nothing returning event_id`)).rows.length > 0;
}

type Standing = Pick<BillingAccount, 'plan' | 'status' | 'current_period_ends_at' | 'grace_ends_at' | 'subscription_id'>;
export async function saveStanding(tx: Transaction, organizationId: string, one: Standing): Promise<void> {
  await tx.execute(sql`
    update subscriptions set plan = ${one.plan}, status = ${one.status}, current_period_ends_at = ${one.current_period_ends_at}, grace_ends_at = ${one.grace_ends_at}, provider_subscription_id = ${one.subscription_id} where organization_id = ${organizationId}`);
}

export type PaymentRow = { invoice: string; subtotal_cents: number; tax_cents: number; total_cents: number; paid_at: string; period_starts_at: string; period_ends_at: string };
/** The provider lists them every time: only the new ones are added. */
export async function addPayment(tx: Transaction, organizationId: string, one: PaymentRow): Promise<void> {
  await tx.execute(sql`
    insert into subscription_payments (id, organization_id, created_by, provider_invoice_id, subtotal_cents, tax_cents, total_cents, paid_at, period_starts_at, period_ends_at)
    values (${crypto.randomUUID()}, ${organizationId}, 'system', ${one.invoice}, ${one.subtotal_cents}, ${one.tax_cents}, ${one.total_cents}, ${one.paid_at}, ${one.period_starts_at}, ${one.period_ends_at})
    on conflict (provider_invoice_id) do nothing`);
}
