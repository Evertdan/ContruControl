import { sql } from 'drizzle-orm';
import type { Role } from '@/core/shared/permissions';
import type { Database } from './client';
import { findSubscription, type Subscription } from './subscriptions';
import { withOrganization, type Transaction } from './tenant';

/** `organizations` has no row security, because this lookup happens before the company is known. */
export async function findOrganizationId(db: Database, clerkOrganizationId: string): Promise<string | undefined> {
  const { rows } = await db.execute<{ id: string }>(sql`select id from organizations where clerk_org_id = ${clerkOrganizationId}`);
  return rows[0]?.id;
}

export type Membership = { id: string; role: Role; status: 'pending' | 'active' | 'revoked'; projectIds: string[]; subscription: Subscription };

export const findMembership = (db: Database, organizationId: string, userId: string): Promise<Membership | undefined> =>
  withOrganization(db, organizationId, async (tx) => {
    const { rows } = await tx.execute<Omit<Membership, 'subscription'>>(sql`
      select m.id, m.role, m.status, coalesce(array_agg(p.project_id::text) filter (where p.id is not null), '{}') as "projectIds"
      from team_members m
      left join project_members p on p.organization_id = m.organization_id and p.team_member_id = m.id and p.removed_at is null
      where m.organization_id = ${organizationId} and m.user_id = ${userId}
      group by m.id, m.role, m.status`);
    return rows[0] && { ...rows[0], subscription: await findSubscription(tx, organizationId) };
  });

/** Who works in this company now, and in which projects. */
export async function activeMembers(tx: Transaction): Promise<{ userId: string; role: Role; projectIds: string[] }[]> {
  const { rows } = await tx.execute<{ userId: string; role: Role; projectIds: string[] }>(sql`
    select m.user_id as "userId", m.role, coalesce(array_agg(p.project_id::text) filter (where p.id is not null), '{}') as "projectIds"
    from team_members m left join project_members p on p.team_member_id = m.id and p.removed_at is null
    where m.status = 'active' and m.user_id is not null group by m.id, m.user_id, m.role order by m.id`);
  return rows;
}
