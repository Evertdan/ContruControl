import { sql } from 'drizzle-orm';
import type { Role } from '@/core/shared/permissions';
import { holdPerson } from './new-organization';
import type { Transaction } from './tenant';

export type FoundInvitation = {
  id: string; role: Role; status: 'pending' | 'active' | 'revoked'; is_expired: boolean;
  /** The verified email of this account is the one that was invited. */
  is_for_me: boolean;
  /** This account already took this place. */
  is_mine: boolean;
  /** This account has another place in the company, with another email. */
  has_other: boolean;
  /** The data of the company is already being erased. */
  is_being_erased: boolean;
};

/** Locks the invitation, so accepting and cancelling at once leave only one of them. */
export async function lockInvitation(tx: Transaction, hash: string, userId: string): Promise<FoundInvitation | undefined> {
  const { rows } = await tx.execute<FoundInvitation>(sql`
    select m.id, m.role, m.status, coalesce(m.invitation_expires_at <= now(), true) as is_expired, m.user_id is not distinct from ${userId} as is_mine,
      exists (select 1 from auth_users u where u.id = ${userId} and u.email_verified and lower(u.email) = m.email) as is_for_me,
      exists (select 1 from team_members o where o.user_id = ${userId} and o.id <> m.id) as has_other,
      exists (select 1 from organizations g where g.id = m.organization_id and g.erasure_started_at is not null) as is_being_erased
    from team_members m where m.invitation_hash = ${hash} for update of m`);
  return rows[0];
}

/** The link stays saved: opening it again recognizes who accepted it. Answers whether the person still has an account. */
export async function acceptInvitation(tx: Transaction, id: string, userId: string): Promise<boolean> {
  if (!(await holdPerson(tx, userId))) return false;
  await tx.execute(sql`
    update team_members m set user_id = u.id, name = u.name, status = 'active', accepted_at = now()
    from auth_users u where u.id = ${userId} and m.id = ${id}`);
  return true;
}
