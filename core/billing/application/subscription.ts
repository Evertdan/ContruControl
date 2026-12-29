import type { AuthContext } from '@/core/access/application/get-auth-context';
import { AppError } from '@/core/shared/errors';
import { authorize } from '@/core/shared/permissions';
import { findClosing } from '@/db/account';
import { database, type Database } from '@/db/client';
import { findSubscription, lockPlan, planUsage } from '@/db/subscriptions';
import { withOrganization, type Transaction } from '@/db/tenant';
import { daysLeft, isOver, limitsOf, plans, readOnlySince, type Limits } from '../domain/plans';

/** The plan of the company, how much of it is used and the ones that there are. */
export async function getSubscription(person: AuthContext, db: Database = database(), now = new Date()) {
  authorize(person, 'organization.read');
  return withOrganization(db, person.organizationId, async (tx) => {
    const subscription = await findSubscription(tx, person.organizationId);
    const read_only_since = readOnlySince(subscription, now) ?? null;
    const status = read_only_since && subscription.status !== 'cancelled' ? 'read_only' : subscription.status;
    return {
      ...subscription, status, read_only_since, closes_at: (await findClosing(tx, person.organizationId)).closes_at, trial_days_left: status === 'trialing' ? daysLeft(subscription.trial_ends_at, now) : null,
      limits: limitsOf(subscription.plan), usage: await planUsage(tx), plans: Object.entries(plans).map(([id, plan]) => ({ id, ...plan })),
    };
  });
}

const full: Record<keyof Limits, (limit: number) => string> = {
  users: (limit) => `Tu plan incluye ${limit} usuarios y todavía no se puede cambiar de plan desde la app. Para agregar a alguien, quita un acceso o cancela una invitación.`,
  projects: (limit) => `Tu plan incluye ${limit} obras activas. Todavía no se puede cambiar de plan desde la app: para agregar otra, termina o suspende una obra.`,
};
/** Call it after adding, in the same transaction: if it does not fit, nothing is added. */
export async function stayWithinPlan(tx: Transaction, organizationId: string, kind: keyof Limits): Promise<void> {
  await lockPlan(tx, organizationId);
  const limits = limitsOf((await findSubscription(tx, organizationId)).plan);
  if (isOver(limits, kind, (await planUsage(tx))[kind])) throw new AppError('PLAN_LIMIT_REACHED', full[kind](limits[kind]!));
}
