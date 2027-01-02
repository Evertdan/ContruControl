import { closingCompanies } from '@/db/account';
import { findAccount, forgetCheckout, tryCharges } from '@/db/billing';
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
 * Nothing else is charged to a company that is closing: no plan of its customer, also one that we did not save, nor a page that could
 * still be paid. What was paid for its plan lasts until its end, unless the company is being erased. It fails if it cannot be sure, so
 * whoever calls it tries again.
 */
export async function stopCharges(organizationId: string, { userId = 'system', isErasing = false }: Why = {}, db: Database = database()): Promise<void> {
  const read = () => withOrganization(db, organizationId, (tx) => findAccount(tx, organizationId));
  const account = await read();
  if (!account?.customer_id) return; // nobody can be charged without one
  const provider = billingProvider();
  if (!provider) throw new Error('A company that is closing may have a plan, and there is no billing service');
  const paid = account.checkout_id && (await provider.dropCheckout(account.checkout_id));
  // What is saved here may be old: if the plan is cancelled, the provider says so. The one that was saved goes first, so it stays.
  const alive: string[] = [];
  const failures: unknown[] = [];
  /** One that fails does not keep the others charging. */
  const each = async (ids: Iterable<string | null | undefined | false>, work: (id: string) => Promise<void>) => {
    for (const id of ids) if (id) await work(id).catch((error) => failures.push(error));
  };
  await each(new Set([account.subscription_id, paid, ...(await provider.aliveOf(account.customer_id))]), async (id) => {
    if (!(await hasEnded(provider, id, userId, db))) alive.push(id);
  });
  const now = await read();
  await each(alive, async (id) => {
    const isPlan = id === now?.subscription_id && !isErasing;
    if (isPlan && now.status === 'cancelled') return;
    const isAtOnce = !isPlan || isOwed(now); // another one gives no plan, so nothing of it is left to last
    await provider.cancel(id, isAtOnce ? 'now' : 'period_end');
    if (!(await hasEnded(provider, id, userId, db)) && isAtOnce) throw new Error('A plan is still alive after it was cancelled');
  });
  if (failures.length > 0) throw failures[0];
  if (account.checkout_id) await withOrganization(db, organizationId, (tx) => forgetCheckout(tx, organizationId, account));
  if (isErasing && (await provider.aliveOf(account.customer_id)).length > 0) throw new Error('A customer still has a plan');
}

/** The payments of an erased company whose notice was lost. The notices of the provider only come again for three days. */
export async function findLatePayments(organizationId: string, db: Database = database()): Promise<void> {
  const provider = billingProvider();
  for (const id of (await provider?.madeFor(organizationId)) ?? []) await settle(provider!, id, {}, db);
}

export async function eachOf(companies: string[], route: string, work: (organizationId: string) => Promise<unknown>): Promise<void> {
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
    if (account?.subscription_id) {
      await settle(provider, account.subscription_id, {}, db);
      // Only while nobody is upgrading: an invoice that was left halfway is not owed.
      await db.transaction(async (lock) => { if (await tryCharges(lock, id)) await provider.dropUpgrades(account.customer_id!); });
    } else if (account?.checkout_id) await reviewPage(provider, id, account.checkout_id, db);
  });
}
