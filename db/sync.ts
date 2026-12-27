import { sql } from 'drizzle-orm';
import type { Transaction } from './tenant';

/** What the phone needs to know of the saved record. The rest arrives with the download. */
export type SavedResult =
  | { status: 'applied'; record: { id: string; version?: number; folio?: string } }
  | { status: 'rejected'; error: { code: string; message: string; fields?: Record<string, string> } };
type SavedOperation = { user_id: string; payload_hash: string; result: SavedResult };

/** Makes a second delivery of the same operation wait until the first one ends. */
export const lockOperation = async (tx: Transaction, id: string) => void (await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${id}, 0))`));

export async function findOperation(tx: Transaction, id: string): Promise<SavedOperation | undefined> {
  const { rows } = await tx.execute<SavedOperation>(sql`select user_id, payload_hash, result from sync_operations where id = ${id}`);
  return rows[0];
}

type Operation = { id: string; organizationId: string; userId: string; deviceId: string; type: string; hash: string; result: SavedResult };
/** False when the id belongs to an operation of another company, which nobody here can see. */
export async function saveOperation(tx: Transaction, { id, organizationId, userId, deviceId, type, hash, result }: Operation): Promise<boolean> {
  const { rowCount } = await tx.execute(sql`
    insert into sync_operations (id, organization_id, created_by, user_id, device_id, type, payload_hash, result)
    values (${id}, ${organizationId}, ${userId}, ${userId}, ${deviceId}, ${type}, ${hash}, ${JSON.stringify(result)}::jsonb) on conflict (id) do nothing`);
  return rowCount === 1;
}

/** A place in the log of changes: the transaction and its row. */
export type LogPlace = [xid: string, seq: string];
export type LoggedChange = { xid: string; seq: string; project_id: string | null; entity_type: string; entity_id: string };

/** From here on, everything that a query made now could miss. */
export async function logEnd(tx: Transaction): Promise<LogPlace> {
  const { rows } = await tx.execute<{ xid: string }>(sql`select pg_snapshot_xmin(pg_current_snapshot())::text as xid`);
  return [rows[0]!.xid, '0'];
}

/** Only transactions that no older one can still precede, so a slow one is never skipped. */
export async function listChanges(tx: Transaction, [xid, seq]: LogPlace, limit: number): Promise<LoggedChange[]> {
  const { rows } = await tx.execute<LoggedChange>(sql`
    select xid::text as xid, seq::text as seq, project_id, entity_type, entity_id from change_log
    where xid < pg_snapshot_xmin(pg_current_snapshot()) and (xid, seq) > (${xid}::xid8, ${seq}::bigint)
    order by change_log.xid, change_log.seq limit ${limit}`);
  return rows;
}

/** The next ids of a table. With `days`, only what changed lately. */
export async function idsAfter(tx: Transaction, table: string, after: string, limit: number, { days, among }: { days?: number; among?: string[] } = {}): Promise<string[]> {
  const { rows } = await tx.execute<{ id: string }>(sql`
    select id from ${sql.identifier(table)} where id > ${after}::uuid
      ${days ? sql`and updated_at > now() - ${days}::int * interval '1 day'` : sql``} ${among ? sql`and id = any(${sql.param(among)}::uuid[])` : sql``}
    order by id limit ${limit}`);
  return rows.map(({ id }) => id);
}

export async function forgetChanges(tx: Transaction, days: number): Promise<void> {
  await tx.execute(sql`delete from change_log where changed_at < now() - ${days}::int * interval '1 day'`);
}
