import type { AuthContext } from '@/core/access/application/get-auth-context';
import { AppError } from '@/core/shared/errors';
import { authorize } from '@/core/shared/permissions';
import { findCompany } from '@/db/access';
import { findClosing } from '@/db/account';
import { findAccount, lastConsent } from '@/db/billing';
import { database, type Database } from '@/db/client';
import { findSubscription, lockPlan, planUsage } from '@/db/subscriptions';
import { withOrganization, type Transaction } from '@/db/tenant';
import { billingProvider } from '@/lib/server/billing';
import { consentDay, consentText, keepingOf, nextChargeAt, nextPlanOf, partsOf, withTax } from '../domain/billing';
import { postponedCharge } from './announce-renewals';
import { daysLeft, isOver, limitsOf, plans, readOnlySince, type Limits } from '../domain/plans';

/** The plan of the company, how much of it is used and the ones that there are. */
export async function getSubscription(person: AuthContext, db: Database = database(), now = new Date()) {
  authorize(person, 'organization.read');
  const { timezone } = await findCompany(db, person.organizationId);
  return withOrganization(db, person.organizationId, async (tx) => {
    const subscription = await findSubscription(tx, person.organizationId);
    const read_only_since = readOnlySince(subscription, now) ?? null;
    const account = await findAccount(tx, person.organizationId);
    const first_charge_at = nextChargeAt(account ?? { ...subscription, subscription_id: null }, now);
    const accepted = account?.subscription_id ? await lastConsent(tx, person.organizationId, account.hired_total_cents) : undefined;
    const next_plan = account?.subscription_id && !read_only_since ? nextPlanOf(account, accepted) : null;
    const { closes_at } = await findClosing(tx, person.organizationId);
    const day = consentDay(first_charge_at, timezone, now);
    const status = read_only_since && subscription.status !== 'cancelled' ? 'read_only' : subscription.status;
    return {
      ...subscription, status, read_only_since, closes_at, trial_days_left: status === 'trialing' ? daysLeft(subscription.trial_ends_at, now) : null,
      limits: limitsOf(subscription.plan), usage: await planUsage(tx), plans: Object.entries(plans).map(([id, plan]) => {
        const amounts = withTax(plan.price_cents);
        return { id, ...plan, ...amounts, consent_text: consentText({ name: plan.name, total_cents: amounts.total_cents }, day) };
      }),
      can_pay: billingProvider() !== undefined, is_hired: Boolean(account?.subscription_id), hired_price: account?.subscription_id && account.hired_total_cents ? partsOf(account.hired_total_cents) : null, first_charge_at, next_plan, /** What to accept to go on with a cancelled one. */ keep: account && !closes_at ? keepingOf(account, accepted, timezone, now) : null, next_charge_at: account?.subscription_id && status === 'active' ? subscription.current_period_ends_at : null, postponed_charge: await postponedCharge(tx, person, now),
    };
  });
}

/** Nothing is hired while the company closes. */
const orHire = (isClosing: boolean) => (isClosing ? '. Para contratar un plan con más, primero hay que cancelar el cierre de la cuenta.' : ', o un Admin puede contratar un plan con más en Ajustes, en Plan y pago.');
const orChange = ', o un Admin puede cambiar a un plan con más en Ajustes, en Plan y pago.';
const full: Record<keyof Limits, (limit: number, isTrial: boolean, more: string) => string> = {
  users: (limit, isTrial, more) => `Tu ${isTrial ? 'prueba' : 'plan'} incluye ${limit} usuarios. Para agregar a alguien, quita un acceso o cancela una invitación${more}`,
  projects: (limit, isTrial, more) => `Tu ${isTrial ? 'prueba' : 'plan'} incluye ${limit} obras activas. Para agregar otra, termina o suspende una obra${more}`,
};
/** Call it after adding, in the same transaction: if it does not fit, nothing is added. */
export async function stayWithinPlan(tx: Transaction, organizationId: string, kind: keyof Limits): Promise<void> {
  await lockPlan(tx, organizationId);
  const { plan, status } = await findSubscription(tx, organizationId);
  const limits = limitsOf(plan);
  if (!isOver(limits, kind, (await planUsage(tx))[kind])) return;
  const [isTrial, canPay] = [plan === 'trial', billingProvider() !== undefined];
  const isClosing = canPay && (await findClosing(tx, organizationId)).closes_at !== null;
  const canGrow = canPay && !isClosing && status === 'active' && plan !== 'company';
  throw new AppError('PLAN_LIMIT_REACHED', full[kind](limits[kind]!, isTrial && canPay, isTrial && canPay ? orHire(isClosing) : canGrow ? orChange : '.'));
}
