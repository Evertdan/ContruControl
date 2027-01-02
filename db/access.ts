import { sql } from 'drizzle-orm';
import type { Limits } from '@/core/shared/approval';
import type { Role } from '@/core/shared/permissions';
import type { Database } from './client';
import { findSubscription, type Subscription } from './subscriptions';
import { withOrganization, type Transaction } from './tenant';

/** `organizations` has no row security, because this lookup happens before the company is known. */
export async function findStanding(db: Pick<Database, 'execute'>, organizationId: string): Promise<{ /** When its erasing began. */ erasing_since: string | null } | undefined> {
  const { rows } = await db.execute<{ erasing_since: string | null }>(sql`select to_char(erasure_started_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as erasing_since from organizations where id = ${organizationId}`);
  return rows[0];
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
    // Every ten minutes is enough to know who is around, without a write in each request nor waiting for who edits the member.
    // What the person captures shows this name, so a new one arrives here too.
    if (rows[0]?.status === 'active') await tx.execute(sql`
      update team_members m set last_access_at = now(), name = coalesce((select s.name from user_settings s where s.user_id = m.user_id), m.name) where id in (select id from team_members where id = ${rows[0].id} and (last_access_at is null or last_access_at < now() - interval '10 minutes') for update skip locked)`);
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

/** One at a time replaces or verifies the registration of an email. The library writes in the row from its own connection, so the lock is not on the row. */
const lockRegistration = (tx: { execute: Database['execute'] }, email: string) => tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`registration:${email}`}, 0))`);

/** Nobody proved that this email is theirs, so another registration starts again. Its owner may be verifying it now: then it waits, and finds a verified account. */
export const forgetUnverified = (db: Database, email: string): Promise<void> =>
  db.transaction(async (tx) => {
    await lockRegistration(tx, email);
    await tx.execute(sql`delete from auth_users where email = ${email} and not email_verified`);
  });

/** Does something while nobody can replace this registration, or nothing if it is already gone. */
export const keepingRegistration = <T>(db: Database, { id, email }: { id: string; email: string }, act: () => Promise<T>): Promise<T | undefined> =>
  db.transaction(async (tx) => {
    await lockRegistration(tx, email);
    const { rows } = await tx.execute(sql`select 1 from auth_users where id = ${id} and not email_verified`);
    return rows.length ? act() : undefined;
  });

/** The preferences of a new person, with the name and phone of their registration. */
export async function saveProfile(db: Database, userId: string): Promise<void> {
  await db.execute(sql`insert into user_settings (user_id, name, phone) select id, name, phone from auth_users where id = ${userId} on conflict (user_id) do nothing`);
}

export async function findProfile(db: Database, userId: string): Promise<{ name: string; email: string | null; phone: string | null } | null> {
  const { rows } = await db.execute<{ name: string; email: string | null; phone: string | null }>(sql`
    select s.name, u.email, s.phone from user_settings s left join auth_users u on u.id = s.user_id where s.user_id = ${userId}`);
  return rows[0] ?? null;
}

export async function findCompany(db: Database, organizationId: string): Promise<{ name: string; timezone: string } & Limits> {
  const { rows } = await db.execute<{ name: string; timezone: string } & Limits>(sql`
    select name, timezone, auto_approve_limit_cents::float8 as auto_approve_limit_cents, manager_approve_limit_cents::float8 as manager_approve_limit_cents from organizations where id = ${organizationId}`);
  return rows[0]!;
}

export type OpenSession = { id: string; user_agent: string | null; created_at: string };

/** The newest first. These tables have no row security: every query needs the person. */
export async function openSessions(db: Database, userId: string): Promise<OpenSession[]> {
  const { rows } = await db.execute<OpenSession>(sql`select id, user_agent, created_at from auth_sessions where user_id = ${userId} and expires_at > now() order by created_at desc, id`);
  return rows;
}

/** Closes one, or every other when `id` is not given. Never the one that is asking. */
export async function closeSessions(db: Database, userId: string, current: string, id?: string): Promise<void> {
  await db.execute(sql`delete from auth_sessions where user_id = ${userId} and id <> ${current} ${id === undefined ? sql`` : sql`and id = ${id}`}`);
}
