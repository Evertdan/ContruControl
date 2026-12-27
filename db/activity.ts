import { sql } from 'drizzle-orm';
import type { Action } from '@/core/shared/permissions';
import type { Transaction } from './tenant';

type Fields = Record<string, string | number | boolean | null | undefined>;
export type Change = {
  organizationId: string;
  userId: string;
  action: Action;
  entityType: string;
  entityId: string;
  projectId?: string;
  /** One sentence in Spanish. People who can open the record read it, so it never has costs or wages. */
  summary: string;
  before?: Fields;
  after?: Fields;
  /** 'delete' tells the phones to forget the record; the default, to download it again. */
  operation?: 'upsert' | 'delete';
};

function differences(before: Fields = {}, after: Fields = {}) {
  const names = [...new Set([...Object.keys(before), ...Object.keys(after)])];
  const changed = names.map((name) => [name, { from: before[name] ?? null, to: after[name] ?? null }] as const);
  return Object.fromEntries(changed.filter(([, { from, to }]) => from !== to));
}

/**
 * Records who changed what, and marks the record for the phones to download. It takes the
 * transaction of the change itself, so both are saved or neither is.
 */
export async function recordChange(tx: Transaction, change: Change): Promise<void> {
  const { organizationId, userId, action, entityType, entityId, projectId = null, summary, operation = 'upsert' } = change;
  const changes = JSON.stringify(differences(change.before, change.after));
  await tx.execute(sql`
    insert into audit_log (id, organization_id, created_by, action, entity_type, entity_id, project_id, summary, changes)
    values (${crypto.randomUUID()}, ${organizationId}, ${userId}, ${action}, ${entityType}, ${entityId}, ${projectId}, ${summary}, ${changes}::jsonb)`);
  await tx.execute(sql`
    insert into change_log (organization_id, project_id, entity_type, entity_id, operation)
    values (${organizationId}, ${projectId}, ${entityType}, ${entityId}, ${operation})`);
}
