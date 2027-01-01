import { closingCompanies } from '@/db/account';
import { findAccount, forgetCheckout } from '@/db/billing';
import { database, type Database } from '@/db/client';
import { organizationIds } from '@/db/organizations';
import { withOrganization } from '@/db/tenant';
import { billingProvider } from '@/lib/server/billing';
import type { BillingProvider } from '@/lib/server/billing/provider';
import { withContext } from '@/lib/server/log';
import { reportError } from '@/lib/server/monitor';
import { hasEnded, isOwed, settle } from './settle';

type Why = { userId?: string; isErasing?: boolean };
/**
 * Nothing else is charged to a company that is closing: neither its plan nor a page that could still be paid. What was paid lasts
 * until its end, unless the company is being erased. It fails if it cannot be sure, so whoever calls it tries again.
 */
export async function stopCharges(organizationId: string, { userId = 'system', isErasing = false }: Why = {}, db: Database = database()): Promise<void> {
  const read = () => withOrganization(db, organizationId, (tx) => findAccount(tx, organizationId));
  const account = await read();
  if (!account?.subscription_id && !account?.checkout_id) return;
  const provider = billingProvider();
  if (!provider) throw new Error('A company that is closing has a plan, and there is no billing service');
  // What is saved here may be old: if the plan is cancelled, the provider says so.
  const isAlive = async (id: string) => !(await hasEnded(provider, id, userId, db));
  const paid = account.checkout_id && (await provider.dropCheckout(account.checkout_id));
  const isPaidAlive = paid && (await isAlive(paid));
  const id = (await read())?.subscription_id;
  // It was paid but gives no plan, so nothing would be left to end it later.
  if (isPaidAlive && paid !== id) await provider.cancel(paid, 'now');
  if (account.checkout_id) await withOrganization(db, organizationId, (tx) => forgetCheckout(tx, organizationId, account));
  if (!id || !(await isAlive(id))) return;
  const now = await read();
  if (!now?.subscription_id || (now.status === 'cancelled' && !isErasing)) return;
  await provider.cancel(id, isErasing || isOwed(now) ? 'now' : 'period_end');
  await isAlive(id);
}

async function eachOf(companies: string[], route: string, work: (organizationId: string) => Promise<unknown>): Promise<void> {
  for (const organizationId of companies) {
    await withContext({ request_id: crypto.randomUUID(), route, organization_id: organizationId }, () => work(organizationId).catch(reportError)); // one company must not stop the others
  }
}
/** What could not be done when they asked to close. */
export const stopClosingCharges = async (db: Database = database()) => eachOf(await closingCompanies(db), 'billing.stop', (id) => stopCharges(id, {}, db));

/** The saved page of a company without a plan. It is kept until it cannot be paid and nothing of it is charged. */
async function reviewPage(provider: BillingProvider, organizationId: string, checkoutId: string, db: Database): Promise<void> {
  const { isOpen, subscriptionId } = await provider.findCheckout(checkoutId);
  if (isOpen || (subscriptionId && !(await hasEnded(provider, subscriptionId, 'system', db)))) return;
  await withOrganization(db, organizationId, (tx) => forgetCheckout(tx, organizationId, { checkout_id: checkoutId, checkout_consent_id: null }));
}
/** Once a day, every plan and every page that may have been paid: a notice or an answer may have been lost without leaving a trace here. */
export async function reconcilePlans(db: Database = database()): Promise<void> {
  const provider = billingProvider();
  if (!provider) return;
  await eachOf(await organizationIds(db), 'billing.review', async (id) => {
    const account = await withOrganization(db, id, (tx) => findAccount(tx, id));
    if (account?.subscription_id) await settle(provider, account.subscription_id, {}, db);
    else if (account?.checkout_id) await reviewPage(provider, id, account.checkout_id, db);
  });
}
