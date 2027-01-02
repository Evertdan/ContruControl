import { sql } from 'drizzle-orm';
import { AppError } from '../core/shared/errors.ts';
import { recordChange } from './activity.ts';
import type { Database } from './client';
import { ownMemberships } from './own-companies.ts';
import type { Transaction } from './tenant';

type Queries = Pick<Database, 'execute'>;

// These tables have no row security: every query needs the person. The secret arrives and stays encrypted.
export type TwoSteps = { user_id: string; secret: string; is_on: boolean };

/** `lock`: nobody turns them off or on until the transaction ends. */
export async function findTwoSteps(db: Queries, userId: string, lock = false): Promise<TwoSteps | undefined> {
  const { rows } = await db.execute<TwoSteps>(sql`
    select t.user_id, t.secret, t.verified and u.two_factor_enabled as is_on from auth_two_factors t join auth_users u on u.id = t.user_id where t.user_id = ${userId} ${lock ? sql`for update of t` : sql``}`);
  return rows[0];
}

/** Where to write to this account, if it still exists. */
export const findAddress = async (db: Queries, userId: string) => (await db.execute<{ email: string }>(sql`select email from auth_users where id = ${userId}`)).rows[0]?.email;

/** Whose password was just accepted in the browser that has this challenge. */
export async function findChallenged(db: Database, challenge: string): Promise<TwoSteps | undefined> {
  const { rows } = await db.execute<{ value: string }>(sql`select value from auth_verifications where identifier = ${challenge} and expires_at > now()`);
  return rows[0] && findTwoSteps(db, rows[0].value);
}

/** All at once, and only for the key that made the code. That code is used. */
export async function turnOn(db: Database, { user_id, secret }: TwoSteps, step: number): Promise<boolean> {
  const { rows } = await db.execute(sql`
    with confirmed as (update auth_two_factors set verified = true, last_step = ${step} where user_id = ${user_id} and secret = ${secret} and not verified returning user_id)
    update auth_users set two_factor_enabled = true, updated_at = now() where id in (select user_id from confirmed) returning id`);
  return rows.length > 0;
}

export async function turnOff(db: Queries, userId: string): Promise<void> {
  await db.execute(sql`
    with gone as (delete from auth_two_factors where user_id = ${userId})
    update auth_users set two_factor_enabled = false, updated_at = now() where id = ${userId}`);
}

/** False when that code, or a later one, was already used. Of two browsers at the same time, one enters. */
export async function takeStep(db: Database, userId: string, step: number): Promise<boolean> {
  const { rows } = await db.execute(sql`update auth_two_factors set last_step = ${step} where user_id = ${userId} and (last_step is null or last_step < ${step}) returning id`);
  return rows.length > 0;
}

// What support was asked to remove. It waits 72 hours by the clock of the base, which also refuses to apply it before.
const isWaiting = sql`r.cancelled_at is null and r.applied_at is null and exists (select 1 from auth_two_factors t where t.id = r.two_factor_id)`;
const isDue = sql`r.requested_at <= now() - interval '72 hours'`;

/** `two_factor_id` only if they are on. */
export async function findAccount(db: Queries, email: string): Promise<{ user_id: string; mailbox: string; two_factor_id: string | null } | undefined> {
  const { rows } = await db.execute<{ user_id: string; mailbox: string; two_factor_id: string | null }>(sql`
    select u.id as user_id, u.email as mailbox, t.id as two_factor_id from auth_users u left join auth_two_factors t on t.user_id = u.id and t.verified and u.two_factor_enabled where u.email = ${email} and u.email_verified`);
  return rows[0];
}

/** False when that one was already asked. */
export async function addRemoval(db: Queries, userId: string, twoFactorId: string): Promise<boolean> {
  return (await db.execute(sql`insert into auth_two_step_removals (user_id, two_factor_id) values (${userId}, ${twoFactorId}) on conflict (two_factor_id) where cancelled_at is null do nothing returning id`)).rows.length > 0;
}

export async function waitingRemovals(db: Queries, userId?: string): Promise<{ email: string; due_at: string }[]> {
  const { rows } = await db.execute<{ email: string; due_at: string }>(sql`
    select u.email, to_char((r.requested_at + interval '72 hours') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as due_at from auth_two_step_removals r join auth_users u on u.id = r.user_id
    where ${isWaiting} ${userId ? sql`and r.user_id = ${userId}` : sql``} order by r.requested_at`);
  return rows;
}

export async function cancelRemovals(db: Queries, userId: string): Promise<boolean> {
  return (await db.execute(sql`update auth_two_step_removals r set cancelled_at = now() where r.user_id = ${userId} and ${isWaiting} returning r.id`)).rows.length > 0;
}

/** Entering with the second step shows that nothing was lost. While the code is checked the job waits: either it was first and the code no longer works, or the request ends here.
 * Only one at a time holds a connection for this, and only with a request: many at once would use them all up. */
export async function cancellingRemovals<T>(db: Database, userId: string, enter: () => Promise<T>): Promise<T> {
  if ((await waitingRemovals(db, userId)).length === 0) return enter();
  return db.transaction(async (tx) => {
    const { rows } = await tx.execute(sql`select 1 from auth_two_step_removals r where r.user_id = ${userId} and ${isWaiting} for update of r skip locked`);
    if (rows.length === 0) throw new AppError('RATE_LIMITED', 'Espera un momento e intenta de nuevo.');
    const entered = await enter();
    await cancelRemovals(tx, userId);
    return entered;
  });
}

const idsOf = async (db: Queries, query: ReturnType<typeof sql>) => (await db.execute<{ id: string }>(query)).rows.map(({ id }) => id);
export const dueRemovals = (db: Queries) => idsOf(db, sql`select r.id from auth_two_step_removals r where ${isWaiting} and ${isDue} order by r.requested_at`);
export const untoldRemovals = (db: Queries) => idsOf(db, sql`select r.id from auth_two_step_removals r where r.applied_at is not null and r.told_at is null order by r.applied_at`);

/** Each company where the person works now learns it from its own data: no entry says that there are others. One that is being erased keeps nothing new. */
async function tellCompanies(tx: Transaction, userId: string): Promise<void> {
  for (const { id, member_id } of await ownMemberships(tx, userId)) {
    await tx.execute(sql`select set_config('app.organization_id', ${id}, true)`);
    const { rows } = await tx.execute<{ name: string }>(sql`select coalesce(m.name, m.email) as name from team_members m join organizations o on o.id = m.organization_id where m.id = ${member_id} and o.erasure_started_at is null`);
    if (rows[0]) await recordChange(tx, { organizationId: id, userId: 'system', action: 'team.manage', entityType: 'organization', entityId: id, summary: `Soporte quitó los dos pasos de ${rows[0].name}.`, before: { two_steps: true }, after: { two_steps: false, person: member_id } });
  }
}

/** Takes the two steps away if it still waits, and writes it in the activity: both or neither. Who asks at the same time finds it applied. */
export async function applyRemoval(db: Transaction, id: string): Promise<void> {
  const { rows } = await db.execute<{ user_id: string }>(sql`update auth_two_step_removals r set applied_at = now() where r.id = ${id} and ${isWaiting} and ${isDue} returning r.user_id`);
  if (!rows[0]) return;
  await turnOff(db, rows[0].user_id);
  await tellCompanies(db, rows[0].user_id);
}

/** The email of who must be told, for one turn at a time. */
export async function lockUntold(db: Queries, id: string): Promise<string | undefined> {
  return (await db.execute<{ email: string }>(sql`select u.email from auth_two_step_removals r join auth_users u on u.id = r.user_id where r.id = ${id} and r.applied_at is not null and r.told_at is null for update of r skip locked`)).rows[0]?.email;
}
export const markTold = (db: Queries, id: string) => db.execute(sql`update auth_two_step_removals set told_at = now() where id = ${id}`);
