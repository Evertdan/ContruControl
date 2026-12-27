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

export type Watch = Omit<Notice, 'organizationId' | 'userId'>;
/** All that a person is told by watching the data. One that is already there only follows the data: read or not, it is not told again. One that ended and starts again is news. */
export async function saveWatched(tx: Transaction, { organizationId, userId }: { organizationId: string; userId: string }, notices: Watch[]): Promise<void> {
  const rows = notices.map((one) => ({ ...one, key: `watch:${one.entityType}:${one.entityId}:${one.period}` }));
  await tx.execute(sql`
    update notifications set resolved_at = now()
    where user_id = ${userId} and dedupe_key like 'watch:%' and resolved_at is null and dedupe_key <> all(${sql.param(rows.map(({ key }) => key))}::text[])`);
  if (rows.length === 0) return;
  await tx.execute(sql`
    insert into notifications (id, organization_id, created_by, user_id, type, severity, title, body, entity_type, entity_id, dedupe_key)
    select gen_random_uuid(), ${organizationId}, 'system', ${userId}, n.type, n.severity, n.title, n.body, n."entityType", n."entityId", n.key
    from jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) as n(type text, severity text, title text, body text, "entityType" text, "entityId" uuid, key text)
    on conflict (organization_id, user_id, dedupe_key) do update set resolved_at = null, title = excluded.title, body = excluded.body,
      read_at = case when notifications.resolved_at is null then notifications.read_at end, created_at = case when notifications.resolved_at is null then notifications.created_at else now() end
    where notifications.resolved_at is not null or (notifications.title, notifications.body) is distinct from (excluded.title, excluded.body)`);
}
