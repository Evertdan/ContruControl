import { sql } from 'drizzle-orm';
import type { Device } from '@/lib/server/push';
import type { Transaction } from './tenant';

// The table is of the person and not of a company, so every query here names the person.

const maxDevices = 10;
/** A browser belongs to the last person who accepted the notices in it. The oldest ones make room for the new one. */
export async function saveDevice(tx: Transaction, userId: string, { endpoint, p256dh, auth }: Device): Promise<string> {
  const { rows } = await tx.execute<{ id: string }>(sql`
    insert into push_subscriptions (id, user_id, endpoint, p256dh, auth) values (${crypto.randomUUID()}, ${userId}, ${endpoint}, ${p256dh}, ${auth})
    on conflict (endpoint) do update set id = case when push_subscriptions.user_id = excluded.user_id then push_subscriptions.id else excluded.id end, user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth
    returning id`);
  await tx.execute(sql`delete from push_subscriptions where user_id = ${userId} and id not in (select id from push_subscriptions where user_id = ${userId} order by id = ${rows[0]!.id} desc, created_at desc limit ${maxDevices})`);
  return rows[0]!.id;
}

export async function forgetDevice(tx: Transaction, userId: string, id: string): Promise<void> {
  await tx.execute(sql`delete from push_subscriptions where user_id = ${userId} and id = ${id}`);
}

/** The phone of somebody who still works in this company. */
export async function activeDevice(tx: Transaction, userId: string, id: string): Promise<Device | undefined> {
  const { rows } = await tx.execute<Device>(sql`
    select endpoint, p256dh, auth from push_subscriptions where id = ${id} and user_id = ${userId} and exists (select 1 from team_members where user_id = ${userId} and status = 'active')`);
  return rows[0];
}
