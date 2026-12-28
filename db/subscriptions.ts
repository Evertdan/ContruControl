import { sql, type SQL } from 'drizzle-orm';
import type { Transaction } from './tenant';

export type SubscriptionStatus = 'trialing' | 'active' | 'past_due' | 'read_only' | 'cancelled';
export type Subscription = { plan: 'trial' | 'independent' | 'builder' | 'company'; status: SubscriptionStatus; trial_ends_at: string; current_period_ends_at: string | null; grace_ends_at: string | null };

const instant = (value: SQL) => sql`to_char(${value} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')`;
/** A company without a subscription is in the trial, which starts with the company: there is nothing to forget to create. */
export async function findSubscription(tx: Transaction, organizationId: string): Promise<Subscription> {
  const { rows } = await tx.execute<Subscription>(sql`
    select coalesce(s.plan, 'trial') as plan, coalesce(s.status, 'trialing') as status, ${instant(sql`coalesce(s.trial_ends_at, o.created_at + interval '30 days')`)} as trial_ends_at,
      ${instant(sql`s.current_period_ends_at`)} as current_period_ends_at, ${instant(sql`s.grace_ends_at`)} as grace_ends_at
    from organizations o left join subscriptions s on s.organization_id = o.id where o.id = ${organizationId}`);
  return rows[0]!;
}

export type Usage = { users: number; projects: number };
/** An invitation takes a place too, or a full team could keep inviting. */
export async function planUsage(tx: Transaction): Promise<Usage> {
  const { rows } = await tx.execute<Usage>(sql`select (select count(*) from team_members where status <> 'revoked')::int as users, (select count(*) from projects where status = 'active')::int as projects`);
  return rows[0]!;
}

/** One addition at a time in each company, so two at once do not both take the last place. */
export const lockPlan = async (tx: Transaction, organizationId: string): Promise<void> => void (await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`plan:${organizationId}`}, 0))`));
