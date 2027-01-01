import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { vi } from 'vitest';
import { POST as NOTICE } from '@/app/api/webhooks/billing/route';
import type { Database } from '@/db/client';
import { billingProvider } from '@/lib/server/billing';
import { fakeBilling, type FakeBilling } from '@/lib/server/billing/fake';
import { signNotice } from '@/lib/server/billing/signature';
import type { createCompany } from './fixtures';

export const secret = 'whsec_prueba';
export const DAY = 24 * 60 * 60 * 1000;
export const inDays = (days: number) => new Date(Date.now() + days * DAY).toISOString();
/** The database keeps seconds in what it answers. */
export const second = (moment: string) => `${moment.slice(0, 19)}Z`;

/** Billing without network, whose checkouts wait to be paid. `lib/server/billing` must be mocked. */
export function startBilling(): FakeBilling {
  const billing = fakeBilling({ secret, appUrl: 'https://app.test' });
  vi.mocked(billingProvider).mockReturnValue(billing);
  return billing;
}

/** What the provider sends when something happens to a subscription. */
export async function notify(subscriptionId: string, { id = `evt_${randomUUID().replaceAll('-', '')}`, signature = '', extra = {} } = {}) {
  const body = JSON.stringify({ id, type: 'customer.subscription.updated', data: { object: { object: 'subscription', id: subscriptionId, ...extra } } });
  const answer = await NOTICE(new Request('https://app.test/', { method: 'POST', body, headers: { 'stripe-signature': signature || signNotice(body, secret, new Date()) } }));
  return answer.status;
}

/** A company that already paid a plan, as if it had come back from the checkout. */
export async function hire(db: Database, billing: FakeBilling, company: Awaited<ReturnType<typeof createCompany>>, plan = 'builder', totalCents = 139084) {
  const customerId = await billing.createCustomer(company.id);
  await company.run((tx) => tx.execute(sql`insert into subscriptions (id, organization_id, created_by, plan, status, trial_ends_at, provider_customer_id) values (${randomUUID()}, ${company.id}, 'user', 'trial', 'trialing', now() + interval '20 days', ${customerId}) on conflict (organization_id) do update set provider_customer_id = excluded.provider_customer_id`));
  const checkout = await billing.startCheckout({ id: randomUUID(), customerId, organizationId: company.id, plan, name: 'Plan', totalCents, firstChargeAt: null });
  return billing.pay(checkout.id);
}

/** What the screen sends to keep a cancelled plan, once its date and amount are accepted. */
export const keeping = ({ keep }: { keep: { total_cents: number; next_charge_at: string } | null }, more: object = {}) =>
  ({ id: randomUUID(), total_cents: keep?.total_cents ?? 0, next_charge_at: keep?.next_charge_at ?? inDays(1), accepts_charges: true, ...more });
