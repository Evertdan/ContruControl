import { sql } from 'drizzle-orm';
import type { EntityType } from '@/core/shared/permissions';
import type { Transaction } from './tenant';

export type Notice = {
  organizationId: string;
  /** Who receives it. */
  userId: string;
  type: 'receivables' | 'approvals' | 'projects' | 'stock' | 'attendance' | 'equipment';
  severity: 'critical' | 'warning' | 'info';
  title: string;
  body: string;
  entityType: EntityType;
  entityId: string;
  /** What makes this notice unique for the record: the same one is never sent twice. */
  period: string;
};

/** Leaves a notice for one person, in the transaction of what caused it. */
export async function notify(tx: Transaction, { organizationId, userId, type, severity, title, body, entityType, entityId, period }: Notice): Promise<void> {
  await tx.execute(sql`
    insert into notifications (id, organization_id, created_by, user_id, type, severity, title, body, entity_type, entity_id, dedupe_key)
    values (${crypto.randomUUID()}, ${organizationId}, 'system', ${userId}, ${type}, ${severity}, ${title}, ${body}, ${entityType}, ${entityId}, ${`${type}:${entityType}:${entityId}:${period}`})
    on conflict (organization_id, user_id, dedupe_key) do nothing`);
}
