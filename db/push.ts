import { sql } from 'drizzle-orm';
import type { Device } from '@/lib/server/push';
import type { Database } from './client';
import type { Transaction } from './tenant';

// The table is of the person and not of a company, so every query here names the person.

const maxDevices = 10;
/** Nobody entered in it for 30 days: it may be lost. A session is never extended, so it says when the person entered. Entering again makes it ring. */
export const isInUse = sql`coalesce((select s.created_at from auth_sessions s where s.id = push_subscriptions.session_id), push_subscriptions.created_at) > now() - interval '30 days'`;
/** A browser belongs to the last person who accepted the notices in it, and rings until the session where they did is closed. The oldest ones make room for the new one. */
export async function saveDevice(tx: Transaction, userId: string, sessionId: string | undefined, { endpoint, p256dh, auth }: Device): Promise<string> {
  const { rows } = await tx.execute<{ id: string }>(sql`
    insert into push_subscriptions (id, user_id, session_id, endpoint, p256dh, auth) values (${crypto.randomUUID()}, ${userId}, ${sessionId ?? null}, ${endpoint}, ${p256dh}, ${auth})
    on conflict (endpoint) do update set id = case when push_subscriptions.user_id = excluded.user_id then push_subscriptions.id else excluded.id end, user_id = excluded.user_id, session_id = excluded.session_id, p256dh = excluded.p256dh, auth = excluded.auth
    returning id`);
  await tx.execute(sql`delete from push_subscriptions where user_id = ${userId} and id not in (select id from push_subscriptions where user_id = ${userId} order by id = ${rows[0]!.id} desc, created_at desc limit ${maxDevices})`);
  return rows[0]!.id;
}

/** Who enters again in the same browser goes on with its notices, now in the new session. Those of somebody else end: another person has the phone. Says whether it rings for who entered. */
export async function claimDevice(db: Database, userId: string, id: string, sessionToken: string): Promise<boolean> {
  await db.execute(sql`delete from push_subscriptions where id::text = ${id} and user_id <> ${userId}`);
  const { rows } = await db.execute(sql`update push_subscriptions p set session_id = s.id from auth_sessions s where s.token = ${sessionToken} and s.user_id = ${userId} and p.user_id = ${userId} and p.id::text = ${id} returning p.id`);
  return rows.length > 0;
}

export async function ringsIn(tx: Transaction, userId: string, sessionId: string | undefined): Promise<boolean> {
  return (await tx.execute(sql`select 1 from push_subscriptions where user_id = ${userId} and session_id = ${sessionId ?? null} limit 1`)).rows.length > 0;
}

export async function forgetDevice(tx: Transaction, userId: string, id: string): Promise<void> {
  await tx.execute(sql`delete from push_subscriptions where user_id = ${userId} and id = ${id}`);
}

/** The phone of somebody who still works in this company. */
export async function activeDevice(tx: Transaction, userId: string, id: string): Promise<Device | undefined> {
  const { rows } = await tx.execute<Device>(sql`
    select endpoint, p256dh, auth from push_subscriptions where id = ${id} and user_id = ${userId} and ${isInUse} and exists (select 1 from team_members where user_id = ${userId} and status = 'active')`);
  return rows[0];
}
