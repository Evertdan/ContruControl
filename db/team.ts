import { sql, type SQL } from 'drizzle-orm';
import type { Role } from '@/core/shared/permissions';
import type { Transaction } from './tenant';

export type TeamMember = {
  id: string; name: string | null; email: string; role: Role; status: 'pending' | 'active'; last_access_at: string | null; invited_at: string;
  /** Until when the link of the invitation works. Null while its email has not left. */
  expires_at: string | null; project_ids: string[]; user_id: string | null; version: number;
};
const instant = (value: SQL) => sql`to_char(${value} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')`;

/** Who works in the company and who is invited, or only one of them. */
export async function listTeam(tx: Transaction, id?: string): Promise<TeamMember[]> {
  const { rows } = await tx.execute<TeamMember>(sql`
    select m.id, coalesce(s.name, m.name) as name, m.email, m.role, m.status, ${instant(sql`m.last_access_at`)} as last_access_at, ${instant(sql`m.invited_at`)} as invited_at,
      case when m.status = 'pending' then ${instant(sql`m.invitation_expires_at`)} end as expires_at, m.user_id, m.version,
      coalesce((select array_agg(p.project_id::text order by p.project_id) from project_members p where p.team_member_id = m.id and p.removed_at is null), '{}') as project_ids
    from team_members m left join user_settings s on s.user_id = m.user_id and m.status = 'active'
    where m.status <> 'revoked' ${id ? sql`and m.id = ${id}` : sql``} order by m.status, name nulls last, m.email`);
  return rows;
}

/** Who of the company has the two steps on. Only for an Admin: it says which accounts are easier to take. */
export async function withTwoSteps(tx: Transaction): Promise<Set<string>> {
  const { rows } = await tx.execute<{ id: string }>(sql`
    select m.id from team_members m join auth_users u on u.id = m.user_id join auth_two_factors t on t.user_id = u.id where m.status = 'active' and u.two_factor_enabled and t.verified`);
  return new Set(rows.map(({ id }) => id));
}

/** Whether this account also works in another company. The policy `own_membership` shows its places only for this question. */
export async function worksElsewhere(tx: Transaction, userId: string, organizationId: string): Promise<boolean> {
  await tx.execute(sql`select set_config('app.user_id', ${userId}, true)`);
  const { rows } = await tx.execute(sql`select 1 from team_members where user_id = ${userId} and status = 'active' and organization_id <> ${organizationId} limit 1`);
  await tx.execute(sql`select set_config('app.user_id', '', true)`);
  return rows.length > 0;
}

export type Invitation = { email: string; role: Role };
/** Undefined when the email already is in the team or invited. Whoever left can be invited again, and keeps their history. */
export async function insertInvitation(tx: Transaction, { organizationId, userId }: { organizationId: string; userId: string }, { email, role }: Invitation): Promise<string | undefined> {
  const { rows } = await tx.execute<{ id: string }>(sql`
    insert into team_members (id, organization_id, created_by, email, role)
    values (gen_random_uuid(), ${organizationId}, ${userId}, ${email}, ${role})
    on conflict (organization_id, email) do update set role = excluded.role, status = 'pending', invited_at = now(), accepted_at = null, revoked_at = null,
      invitation_hash = null, invitation_expires_at = null
    where team_members.status = 'revoked' returning id`);
  return rows[0]?.id;
}

export async function findByEmail(tx: Transaction, email: string): Promise<TeamMember | undefined> {
  const { rows } = await tx.execute<{ id: string }>(sql`select id from team_members where email = ${email}`);
  return rows[0] && (await listTeam(tx, rows[0].id))[0];
}

/** Locks an invitation that is waiting. `has_link` says whether an email with a link that still works has left. */
export async function lockPending(tx: Transaction, id: string): Promise<{ has_link: boolean } | undefined> {
  const { rows } = await tx.execute<{ has_link: boolean }>(sql`select coalesce(invitation_expires_at > now(), false) as has_link from team_members where id = ${id} and status = 'pending' for update`);
  return rows[0];
}

/** The link of the email that has just left: from now on the previous one stops working. False when the invitation changed while it was being sent. */
export async function saveLink(tx: Transaction, { id, version }: TeamMember, hash: string, days: number): Promise<boolean> {
  const { rowCount } = await tx.execute(sql`update team_members set invitation_hash = ${hash}, invitation_expires_at = now() + make_interval(days => ${days}), invited_at = now() where id = ${id} and version = ${version} and status = 'pending'`);
  return rowCount === 1;
}

/** `again` is true when it was already cancelled. */
export async function cancelInvitation(tx: Transaction, id: string): Promise<{ email: string; again: boolean } | undefined> {
  const { rows } = await tx.execute<{ email: string }>(sql`
    update team_members set status = 'revoked', revoked_at = now(), invitation_hash = null, invitation_expires_at = null where id = ${id} and status = 'pending' returning email`);
  if (rows[0]) return { ...rows[0], again: false };
  const { rows: before } = await tx.execute<{ email: string }>(sql`select email from team_members where id = ${id} and status = 'revoked' and accepted_at is null`);
  return before[0] && { ...before[0], again: true };
}

/** The projects where a member works are exactly these. False when one of them is not of the company. */
export async function setProjects(tx: Transaction, { organizationId, userId }: { organizationId: string; userId: string }, memberId: string, projectIds: string[]): Promise<boolean> {
  const ids = sql`${sql.param(projectIds)}::uuid[]`;
  await tx.execute(sql`update project_members set removed_at = now() where team_member_id = ${memberId} and removed_at is null and project_id <> all(${ids})`);
  const { rowCount } = await tx.execute(sql`
    insert into project_members (id, organization_id, created_by, project_id, team_member_id)
    select gen_random_uuid(), ${organizationId}, ${userId}, id, ${memberId} from projects where id = any(${ids})
    on conflict (project_id, team_member_id) do update set removed_at = null`);
  return rowCount === projectIds.length;
}

/**
 * Locks what a change of a member touches: first the projects, as who changes the people of a project does, and then the people by id.
 * With every Admin locked, two of them cannot take the role from each other at once.
 */
export async function lockMember(tx: Transaction, id: string, userId: string, projectIds: string[] = [], heirId: string | null = null): Promise<{ member: TeamMember | undefined; isAdmin: boolean }> {
  await tx.execute(sql`
    select 1 from projects where id = any(${sql.param(projectIds)}::uuid[]) or id in (select project_id from project_members where team_member_id = ${id} and removed_at is null)
    order by id for update`);
  const { rows } = await tx.execute<{ user_id: string | null; is_admin: boolean }>(sql`
    select user_id, role = 'admin' and status = 'active' as is_admin from team_members where (role = 'admin' and status = 'active') or id in (${id}, ${heirId}) order by id for update`);
  const member = (await listTeam(tx, id))[0];
  return { member: member?.status === 'active' ? member : undefined, isAdmin: rows.some((one) => one.is_admin && one.user_id === userId) };
}

/** Counts a new version of the projects whose people changed: an edition prepared before does not undo it. */
export async function touchProjects(tx: Transaction, ids: string[]): Promise<void> {
  await tx.execute(sql`update projects set name = name where id = any(${sql.param(ids)}::uuid[])`);
}

export async function setRole(tx: Transaction, id: string, role: Role): Promise<void> {
  await tx.execute(sql`update team_members set role = ${role} where id = ${id}`);
}

/** Whether somebody took this access away, and whether it was this person with the same choice: then the answer was lost. */
export async function findRevocation(tx: Transaction, id: string, userId: string, heirId: string | null): Promise<{ is_same: boolean } | undefined> {
  const { rows } = await tx.execute<{ is_same: boolean }>(sql`
    select coalesce((select a.created_by = ${userId} and a.changes->'transfer_to'->>'to' is not distinct from ${heirId}::text from audit_log a where a.action = 'team.manage' and a.changes->'member'->>'to' = ${id} order by a.created_at desc limit 1), false) as is_same
    from team_members where id = ${id} and status = 'revoked' and user_id is not null`);
  return rows[0];
}

/** What they captured stays with their name. Their session is not touched: they may work in another company. */
export async function revokeMember(tx: Transaction, id: string): Promise<void> {
  await tx.execute(sql`update team_members set status = 'revoked', revoked_at = now(), invitation_hash = null, invitation_expires_at = null where id = ${id}`);
}
