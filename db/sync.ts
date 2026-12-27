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
