import { sql, type SQL } from 'drizzle-orm';
import type { Database } from './client';
import type { SubscriptionStatus } from './subscriptions';
import type { Transaction } from './tenant';

const instant = (value: SQL) => sql`to_char(${value} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')`;
/** The subscription with what ties it to the provider. None of this leaves the server. */
export type BillingAccount = {
  plan: 'trial' | 'independent' | 'builder' | 'company'; status: SubscriptionStatus; trial_ends_at: string | null; current_period_ends_at: string | null; grace_ends_at: string | null;
  customer_id: string | null; subscription_id: string | null; checkout_id: string | null; checkout_url: string | null; checkout_consent_id: string | null; turn: number; /** What the next charge of the plan is, with VAT. */ hired_total_cents: number | null;
};
export async function findAccount(tx: Transaction, organizationId: string, lock = false): Promise<BillingAccount | undefined> {
  const { rows } = await tx.execute<BillingAccount>(sql`
    select plan, status, ${instant(sql`trial_ends_at`)} as trial_ends_at, ${instant(sql`current_period_ends_at`)} as current_period_ends_at, ${instant(sql`grace_ends_at`)} as grace_ends_at,
      provider_customer_id as customer_id, provider_subscription_id as subscription_id, provider_checkout_id as checkout_id, provider_checkout_url as checkout_url, checkout_consent_id, provider_turn::float8 as turn, hired_total_cents::float8 as hired_total_cents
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

type Standing = Pick<BillingAccount, 'plan' | 'status' | 'current_period_ends_at' | 'grace_ends_at' | 'subscription_id' | 'hired_total_cents'>;
export async function saveStanding(tx: Transaction, organizationId: string, one: Standing): Promise<void> {
  await tx.execute(sql`
    update subscriptions set plan = ${one.plan}, status = ${one.status}, current_period_ends_at = ${one.current_period_ends_at}, grace_ends_at = ${one.grace_ends_at}, provider_subscription_id = ${one.subscription_id}, hired_total_cents = ${one.hired_total_cents} where organization_id = ${organizationId}`);
}

export type PaymentRow = { invoice: string; subtotal_cents: number; tax_cents: number; total_cents: number; paid_at: string; period_starts_at: string; period_ends_at: string };
/** The provider lists them every time: only the new ones are added. */
export async function addPayment(tx: Transaction, organizationId: string, one: PaymentRow): Promise<void> {
  await tx.execute(sql`
    insert into subscription_payments (id, organization_id, created_by, provider_invoice_id, subtotal_cents, tax_cents, total_cents, paid_at, period_starts_at, period_ends_at)
    values (${crypto.randomUUID()}, ${organizationId}, 'system', ${one.invoice}, ${one.subtotal_cents}, ${one.tax_cents}, ${one.total_cents}, ${one.paid_at}, ${one.period_starts_at}, ${one.period_ends_at})
    on conflict (provider_invoice_id) do nothing`);
}

/** What was charged to a company that is already erased goes with what was kept of it, once. False if we erased no such company, or its customer was another. */
export async function keepLatePayments(db: Database, organizationId: string, customerId: string, payments: PaymentRow[]): Promise<boolean> {
  const list = JSON.stringify(payments.map(({ invoice, ...one }) => ({ provider_invoice_id: invoice, ...one })));
  return (await db.execute<{ is_erased: boolean }>(sql`select keep_late_payments(${organizationId}, ${customerId}, ${list}::jsonb) as is_erased`)).rows[0]!.is_erased;
}

/** The subscription of the company, which it did not need during its trial. */
export async function openAccount(tx: Transaction, organizationId: string, userId: string): Promise<BillingAccount> {
  await tx.execute(sql`
    insert into subscriptions (id, organization_id, created_by, plan, status, trial_ends_at)
    select ${crypto.randomUUID()}, id, ${userId}, 'trial', 'trialing', created_at + interval '30 days' from organizations where id = ${organizationId} on conflict (organization_id) do nothing`);
  return (await findAccount(tx, organizationId))!;
}
/** The one that was saved first, if two arrive together. */
export async function saveCustomer(tx: Transaction, organizationId: string, customerId: string): Promise<string> {
  const { rows } = await tx.execute<{ id: string }>(sql`update subscriptions set provider_customer_id = coalesce(provider_customer_id, ${customerId}) where organization_id = ${organizationId} returning provider_customer_id as id`);
  return rows[0]!.id;
}
/** From now on, only the page of this consent can be saved. The one that there was stays until it cannot be paid. */
export const claimCheckout = async (tx: Transaction, organizationId: string, consentId: string): Promise<void> => void (await tx.execute(sql`
  update subscriptions set checkout_consent_id = ${consentId}, provider_checkout_url = null where organization_id = ${organizationId}`));
/** False if another consent took its place, or there is already a plan. */
export async function saveCheckout(tx: Transaction, organizationId: string, consentId: string, one: { id: string; url: string }): Promise<boolean> {
  const { rows } = await tx.execute(sql`
    update subscriptions set provider_checkout_id = ${one.id}, provider_checkout_url = ${one.url} where organization_id = ${organizationId} and provider_subscription_id is null and checkout_consent_id = ${consentId} returning id`);
  return rows.length > 0;
}
/** True if nobody saved this page, and from now on nobody can: its consent does not open another one. */
export async function abandonCheckout(tx: Transaction, organizationId: string, consentId: string, checkoutId: string): Promise<boolean> {
  const account = await lockAccount(tx, organizationId);
  if (account?.checkout_id === checkoutId) return false;
  if (account?.checkout_consent_id === consentId) await tx.execute(sql`update subscriptions set checkout_consent_id = null where organization_id = ${organizationId}`);
  return true;
}
/** It cannot be paid any more, and its consent does not open another one. Without an address, another consent is replacing it: that one stays, unless it is `one`'s. */
export const forgetCheckout = async (tx: Transaction, organizationId: string, one: Pick<BillingAccount, 'checkout_id' | 'checkout_consent_id'>): Promise<void> => void (await tx.execute(sql`
  update subscriptions set provider_checkout_id = null, provider_checkout_url = null,
    checkout_consent_id = case when provider_checkout_url is null and checkout_consent_id is distinct from ${one.checkout_consent_id}::uuid then checkout_consent_id end
  where organization_id = ${organizationId} and (provider_checkout_id = ${one.checkout_id} or checkout_consent_id = ${one.checkout_consent_id})`));

/** `is_recent` is of this hour. */
type Consent = { plan: string; total_cents: number; first_charge_at: string | null; accepted_at: string; is_recent: boolean };
type NewConsent = Omit<Consent, 'is_recent' | 'accepted_at'> & { id: string; organizationId: string; userId: string; subtotal_cents: number; tax_cents: number; accepted_text: string; ip_address: string };
/** Asking again with the same id gives the first one. Nothing if the id is of another company. */
export async function saveConsent(tx: Transaction, one: NewConsent): Promise<{ consent: Consent | undefined; isNew: boolean }> {
  const { rows: added } = await tx.execute(sql`
    insert into subscription_consents (id, organization_id, created_by, plan, subtotal_cents, tax_cents, total_cents, frequency, first_charge_at, accepted_text, ip_address)
    values (${one.id}, ${one.organizationId}, ${one.userId}, ${one.plan}, ${one.subtotal_cents}, ${one.tax_cents}, ${one.total_cents}, 'month', ${one.first_charge_at}, ${one.accepted_text}, ${one.ip_address}) on conflict (id) do nothing returning id`);
  const { rows } = await tx.execute<Consent>(sql`select plan, total_cents::float8 as total_cents, ${instant(sql`first_charge_at`)} as first_charge_at, ${instant(sql`created_at`)} as accepted_at, created_at > now() - interval '1 hour' as is_recent from subscription_consents where id = ${one.id} and organization_id = ${one.organizationId}`);
  return { consent: rows[0], isNew: added.length > 0 };
}

export type Payment = Omit<PaymentRow, 'invoice'> & { id: string };
/** Ten years of monthly payments. */
export async function listPayments(tx: Transaction, organizationId: string): Promise<Payment[]> {
  const { rows } = await tx.execute<Payment>(sql`
    select id, subtotal_cents::float8 as subtotal_cents, tax_cents::float8 as tax_cents, total_cents::float8 as total_cents, ${instant(sql`paid_at`)} as paid_at, ${instant(sql`period_starts_at`)} as period_starts_at, ${instant(sql`period_ends_at`)} as period_ends_at
    from subscription_payments where organization_id = ${organizationId} order by subscription_payments.paid_at desc, id limit 120`);
  return rows;
}

/** What was accepted with this id. `is_last` if nobody in the company accepted anything later. */
export async function findConsent(tx: Transaction, organizationId: string, id: string) {
  return (await tx.execute<Consent & { accepted_text: string; is_last: boolean }>(sql`
    select plan, total_cents::float8 as total_cents, ${instant(sql`first_charge_at`)} as first_charge_at, accepted_text, ${instant(sql`created_at`)} as accepted_at, created_at > now() - interval '1 hour' as is_recent,
      not exists (select 1 from subscription_consents later where later.organization_id = one.organization_id and later.created_at > one.created_at) as is_last
    from subscription_consents one where id = ${id} and organization_id = ${organizationId}`)).rows[0];
}

export type Accepted = { user_id: string; plan: string; at: string; total_cents: number; first_charge_at: string | null };
/** Of this total, if it is known: one that was accepted later may have never been charged. */
export async function lastConsent(tx: Transaction, organizationId: string, totalCents: number | null): Promise<Accepted | undefined> {
  return (await tx.execute<Accepted>(sql`
    select created_by as user_id, plan, ${instant(sql`created_at`)} as at, total_cents::float8 as total_cents, ${instant(sql`first_charge_at`)} as first_charge_at
    from subscription_consents where organization_id = ${organizationId} and (${totalCents}::bigint is null or total_cents = ${totalCents}) order by subscription_consents.created_at desc limit 1`)).rows[0];
}
/** When the plan last stopped being cancelled. */
export async function lastResumption(tx: Transaction, organizationId: string): Promise<string | undefined> {
  return (await tx.execute<{ at: string }>(sql`
    select ${instant(sql`created_at`)} as at from audit_log where organization_id = ${organizationId} and entity_type = 'organization' and entity_id = ${organizationId}
      and changes @> '{"status":{"from":"cancelled","to":"active"}}'::jsonb order by created_at desc limit 1`)).rows[0]?.at;
}
/** What the activity keeps of the email before a charge: that it left, that it did not in time, or that the charge was asked to wait for it. */
export type RenewalMark = { renewal_mail: 'sent' | 'late' | 'moved' | /** It waited all that it could. */ 'limit'; user_id: string; charge_day: string; total_cents: number | null; /** Of one that was sent. */ on_time?: boolean; /** Of one that was moved. */ charge_at?: string; moved_to?: string };
/** Whether it is the last one of its kind for this person: a charge that changes and comes back is news again. */
export async function hasRenewalMark(tx: Transaction, organizationId: string, mark: RenewalMark): Promise<boolean> {
  const changes = Object.fromEntries(Object.entries(mark).filter(([, to]) => to !== null).map(([name, to]) => [name, { to }]));
  const { rows } = await tx.execute<{ is_same: boolean }>(sql`
    select changes @> ${JSON.stringify(changes)}::jsonb as is_same from audit_log where organization_id = ${organizationId} and entity_type = 'organization' and entity_id = ${organizationId}
      and changes @> ${JSON.stringify({ renewal_mail: changes.renewal_mail, user_id: changes.user_id })}::jsonb order by created_at desc limit 1`);
  return rows[0]?.is_same ?? false;
}
/**
 * When this charge was going to come before it was moved for the first time, if it was. Of the same charge are the moves of the last 20 days:
 * it waits 15, and the one of another month is at least 28 away. The first ones were saved without their hour.
 */
export async function firstChargeAt(tx: Transaction, organizationId: string, charge: string): Promise<string | undefined> {
  const { rows } = await tx.execute<{ at: string | null }>(sql`
    select to_json(min(at)) #>> '{}' as at from (
      select coalesce(changes #>> '{charge_at,to}', changes #>> '{charge_day,to}')::timestamptz as at from audit_log
      where organization_id = ${organizationId} and entity_type = 'organization' and entity_id = ${organizationId} and changes @> '{"renewal_mail":{"to":"moved"}}'::jsonb) moved
    where at < ${charge}::timestamptz and at > ${charge}::timestamptz - interval '20 days'`);
  return rows[0]!.at ?? undefined;
}
/** Whether anybody was told of this charge in time or, with `orLate`, at all, also if they left. If another one was told later, this one is news again. */
export async function wasAnnounced(tx: Transaction, organizationId: string, { charge_day, total_cents }: Pick<RenewalMark, 'charge_day' | 'total_cents'>, orLate = false): Promise<boolean> {
  const same = { charge_day: { to: charge_day }, ...(total_cents !== null && { total_cents: { to: total_cents } }) };
  const { rows } = await tx.execute<{ is_told: boolean }>(sql`
    with sent as (select created_at, changes from audit_log where organization_id = ${organizationId} and entity_type = 'organization' and entity_id = ${organizationId} and changes @> '{"renewal_mail":{"to":"sent"}}'::jsonb)
    select exists (select 1 from sent where changes @> ${JSON.stringify({ ...same, ...(!orLate && { on_time: { to: true } }) })}::jsonb
      and created_at > coalesce((select max(created_at) from sent where not changes @> ${JSON.stringify(same)}::jsonb), '-infinity')) as is_told`);
  return rows[0]!.is_told;
}
/** One at a time writes to this person or, with `charge`, moves the charge of the company. */
export const lockRenewal = async (tx: Pick<Transaction, 'execute'>, organizationId: string, userId: string): Promise<void> => void (await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`renewal:${organizationId}:${userId}`}, 0))`));
/** The same lock as `lockRenewal` for the charge, without waiting for it: whoever has it may be asking the provider. */
export const tryCharges = async (tx: Pick<Transaction, 'execute'>, organizationId: string): Promise<boolean> =>
  (await tx.execute<{ is_mine: boolean }>(sql`select pg_try_advisory_xact_lock(hashtextextended(${`renewal:${organizationId}:charge`}, 0)) as is_mine`)).rows[0]!.is_mine;
