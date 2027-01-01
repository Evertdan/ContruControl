import { AppError } from '@/core/shared/errors';
import { activeMembers, findStanding } from '@/db/access';
import { recordChange } from '@/db/activity';
import { addPayment, findAccount, isNoticeKnown, keepLatePayments, lockAccount, markRead, nextTurn, saveStanding, takeNotice, tryCharges, type BillingAccount, type PaymentRow } from '@/db/billing';
import { database, type Database } from '@/db/client';
import { addTask } from '@/db/tasks';
import { withOrganization } from '@/db/tenant';
import { billingProvider } from '@/lib/server/billing';
import type { BillingProvider, RemotePayment } from '@/lib/server/billing/provider';
import { identify } from '@/lib/server/log';
import { reportError } from '@/lib/server/monitor';
import { partsOf, standingOf } from '../domain/billing';
import { plans, type PlanId } from '../domain/plans';

const isPlan = (plan: string | null): plan is PlanId => plan !== null && Object.hasOwn(plans, plan);
const isId = (id: string) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id);
const said = { active: 'quedó activo', cancelled: 'está cancelado', past_due: 'no se pudo cobrar', read_only: 'no se pudo cobrar' };

const rowOf = ({ id, totalCents, paidAt, startsAt, endsAt }: RemotePayment): PaymentRow => ({ invoice: id, ...partsOf(totalCents), paid_at: paidAt, period_starts_at: startsAt, period_ends_at: endsAt });

type Why = { noticeId?: string; userId?: string; /** Whoever calls has the lock of the charges of this company: `tryCharges`. */ isAlone?: boolean };
/**
 * Asks the provider how a subscription is now and leaves the company the same. A notice only starts it, so it does not matter
 * whether it is late, repeated or out of order. The company is the one we wrote in the subscription when it was hired, and
 * it only counts if its customer is the one that we saved for that company. False if the provider does not have it.
 *
 * Answers can come in another order than they were asked for. Nothing is locked while the provider answers: if somebody saved
 * something since this one asked, it asks again. So what is saved was always read after everything saved before.
 */
export async function settle(provider: BillingProvider, subscriptionId: string, { noticeId, userId = 'system', isAlone = false }: Why = {}, db: Database = database(), tries = 8): Promise<boolean> {
  const again = (more: Why = {}) => settle(provider, subscriptionId, { ...(noticeId && { noticeId }), userId, isAlone, ...more }, db, tries - 1);
  const asked = await nextTurn(db);
  const found = await provider.read(subscriptionId);
  const organizationId = found?.organizationId;
  if (!found) {
    reportError(new Error('The billing service does not have a subscription'));
    return false;
  }
  if (!organizationId || !isId(organizationId) || !(await findStanding(db, organizationId))) {
    const isErased = organizationId && isId(organizationId) && (await keepLatePayments(db, organizationId, found.customerId, (await provider.payments(found)).map(rowOf)));
    if (isErased && found.state !== 'over' && !found.endedAt) await provider.cancel(found.id, 'now');
    if (noticeId) await takeNotice(db, noticeId);
    if (!isErased) reportError(new Error('A billing notice is of no company'));
    return true;
  }
  identify({ organization_id: organizationId });
  const payments = await provider.payments(found);
  // Somebody paid for a bigger plan, and whoever had to give it did not finish.
  const upgrade = payments.find(({ upgradeId }) => upgradeId);
  let isBusy = false;
  if (upgrade && upgrade.upgradeId !== found.upgradeId && !found.endedAt && tries > 1) {
    if (isAlone) {
      await provider.finishUpgrade(found.id, upgrade.id);
      return again();
    }
    // Read again with the lock: they may have finished, and then asked for a smaller one. Whoever has the lock may be doing something else.
    const answer = await db.transaction(async (lock) => ((await tryCharges(lock, organizationId)) ? again({ isAlone: true }) : undefined));
    if (answer !== undefined) return answer;
    isBusy = noticeId !== undefined;
  }
  const isLate = await withOrganization(db, organizationId, async (tx) => {
    const account = await lockAccount(tx, organizationId);
    // Without an account, it may have been erased while this one waited: then it starts again and finds no company.
    if (account ? asked < account.turn : !(await findStanding(tx, organizationId))) return true;
    if (noticeId && !isBusy && !(await takeNotice(tx, noticeId))) return false;
    if (!account?.customer_id || account.customer_id !== found.customerId) return void reportError(new Error('A billing notice is of another customer'));
    await markRead(tx, organizationId);
    for (const one of payments) await addPayment(tx, organizationId, rowOf(one));
    const { state } = found;
    if (state === 'pending') return false;
    const isCurrent = account.subscription_id === found.id;
    const hasEnded = state === 'over' || found.endedAt !== null;
    if (!isCurrent && hasEnded) return false;
    if (!isCurrent && account.subscription_id) return void reportError(new Error('A company has two subscriptions'));
    if (!isPlan(found.plan)) reportError(new Error('A subscription has a price that is not ours'));
    const plan = isPlan(found.plan) ? found.plan : isCurrent ? account.plan : 'trial';
    if (plan === 'trial') return false;
    const standing = { plan, ...standingOf({ ...found, state }, isCurrent ? account : null, new Date()) };
    await saveStanding(tx, organizationId, { ...standing, subscription_id: hasEnded ? null : found.id, hired_total_cents: hasEnded ? null : (found.next ?? found).totalCents });
    // The first charge may be too close to wait for the hourly review. The task knows who must be told, if anybody.
    if (!isCurrent) for (const one of await activeMembers(tx)) if (one.role === 'admin') await addTask(tx, 'renewal.mail', { organizationId, userId: one.userId });
    if (plan !== account.plan || standing.status !== account.status) {
      await recordChange(tx, { organizationId, userId, action: 'organization.update', entityType: 'organization', entityId: organizationId, summary: `El plan ${plans[plan].name} ${said[standing.status]}.`, before: { plan: account.plan, status: account.status }, after: { plan, status: standing.status } });
    }
    return false;
  });
  // What was paid is saved, but the notice is not done: without an answer of success it comes again.
  if (!isLate && isBusy) throw new AppError('INVALID_TRANSITION', 'El plan está cambiando en este momento.');
  if (!isLate) return true;
  if (tries === 1) throw new Error('The subscription keeps changing');
  return again();
}

export const isOwed = ({ status }: BillingAccount) => status === 'past_due' || status === 'read_only';
/** What the company has, after asking the provider for its plan or, if its page may have been paid without a notice yet, for that one. */
export async function refresh(provider: BillingProvider, organizationId: string, why: Why, db: Database): Promise<BillingAccount | undefined> {
  const read = () => withOrganization(db, organizationId, (tx) => findAccount(tx, organizationId));
  const account = await read();
  const id = account?.subscription_id ?? (account?.checkout_id ? (await provider.findCheckout(account.checkout_id)).subscriptionId : null);
  if (!id) return account;
  await settle(provider, id, why, db);
  return read();
}

/** What a page that was paid started. True if it already ended, so nothing of it is charged. It fails if the provider does not say. */
export async function hasEnded(provider: BillingProvider, subscriptionId: string, userId: string, db: Database): Promise<boolean> {
  if (!(await settle(provider, subscriptionId, { userId }, db))) throw new Error('The billing service does not have a plan that was paid');
  return Boolean((await provider.read(subscriptionId))?.endedAt);
}

/** A notice of the provider. Refused ones leave no trace; if something fails, the provider sends it again. */
export async function receiveNotice(body: Uint8Array, signature: string | null, db: Database = database()): Promise<void> {
  const provider = billingProvider();
  if (!provider) throw new AppError('NOT_FOUND', 'No encontramos lo que buscas.');
  const notice = provider.readNotice(body, signature, new Date());
  if (!notice) throw new AppError('UNAUTHENTICATED', 'La firma del aviso no es válida.');
  if (!notice.subscriptionId || (await isNoticeKnown(db, notice.id))) return;
  // It may be too soon, or the wrong account: without an answer of success it comes again.
  if (!(await settle(provider, notice.subscriptionId, { noticeId: notice.id }, db))) throw new Error('A billing notice is of a subscription that is not there');
}
