import { sql } from 'drizzle-orm';
import type { Database } from './client';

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
