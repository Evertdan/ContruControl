import { sql } from 'drizzle-orm';
import type { Database } from './client';

export type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];

/** Runs the work seeing only the rows of one company. The setting ends with the transaction. Do not nest it: use `tx`. Only the sync does, to undo a refused use case and keep its result. */
export const withOrganization = <T>(db: Database, organizationId: string, work: (tx: Transaction) => Promise<T>, config?: Parameters<Database['transaction']>[1]) =>
  db.transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.organization_id', ${organizationId}, true)`);
    const result = await work(tx);
    // If the work hid a failed query, PostgreSQL would discard everything and report success.
    await tx.execute(sql`select 1`);
    return result;
  }, config);
