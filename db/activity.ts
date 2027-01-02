import { sql } from 'drizzle-orm';
import type { Action, EntityType } from '@/core/shared/permissions';
import { AppError } from '../core/shared/errors.ts';
import type { Page } from '@/lib/server/page';
import type { Database } from './client';
import { ownMemberships } from './own-companies.ts';
import { withOrganization, type Transaction } from './tenant.ts';

type Fields = Record<string, string | number | boolean | null | undefined>;
export type Change = {
  organizationId: string;
  userId: string;
  action: Action;
  entityType: EntityType;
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

/** Opening a session needs no permission, so it is not one of the actions of the roles. */
async function addEvent(tx: Transaction, event: Omit<Change, 'operation' | 'action'> & { action: Action | 'session.open' }): Promise<void> {
  const { organizationId, userId, action, entityType, entityId, projectId = null, summary } = event;
  const changes = JSON.stringify(differences(event.before, event.after));
  await tx.execute(sql`
    insert into audit_log (id, organization_id, created_by, action, entity_type, entity_id, project_id, summary, changes)
    values (${crypto.randomUUID()}, ${organizationId}, ${userId}, ${action}, ${entityType}, ${entityId}, ${projectId}, ${summary}, ${changes}::jsonb)`);
}

/**
 * Records who changed what, and marks the record for the phones to download. It takes the
 * transaction of the change itself, so both are saved or neither is.
 */
export async function recordChange(tx: Transaction, change: Change): Promise<void> {
  const { organizationId, entityType, entityId, projectId = null, operation = 'upsert' } = change;
  await addEvent(tx, change);
  await tx.execute(sql`
    insert into change_log (organization_id, project_id, entity_type, entity_id, operation)
    values (${organizationId}, ${projectId}, ${entityType}, ${entityId}, ${operation})`);
}

/**
 * Records that a person opened a session, in each company where they work now. Nothing of the company
 * changed, so the phones have nothing to download. The failure of one company does not leave out the others.
 */
export async function recordSignIn(db: Database, userId: string): Promise<void> {
  const companies = await ownMemberships(db, userId);
  const event = { userId, action: 'session.open', entityType: 'organization', summary: 'Inició sesión' } as const;
  const results = await Promise.allSettled(companies.map(({ id }) => withOrganization(db, id, (tx) => addEvent(tx, { ...event, organizationId: id, entityId: id }))));
  const failed = results.find((one) => one.status === 'rejected');
  if (failed) throw failed.reason;
}

export type Activity = {
  id: string; at: string; author_id: string; author: string | null; action: string; entity_type: EntityType; entity_id: string; project_id: string | null; summary: string;
};
/** `everywhere` lists the kinds that the person reads in the whole company; `assigned`, only in their projects. */
export type ActivityFilter = { everywhere: EntityType[]; assigned: EntityType[]; projectIds: string[]; userId?: string; projectId?: string };

/** The latest first. It leaves out the changed values, because they may have costs that the person cannot see. */
export async function listActivity(tx: Transaction, { after, limit }: Page, filter: ActivityFilter): Promise<(Activity & { place: string })[]> {
  if (after && !/^\d{1,18}$/.test(after[0])) throw new AppError('VALIDATION_FAILED', 'No pudimos leer esta lista. Vuelve a abrirla.');
  const place = sql`(extract(epoch from a.created_at) * 1000000)::bigint`;
  const text = (values: string[]) => sql`(select value from jsonb_array_elements_text(${JSON.stringify(values)}::jsonb))`;
  const { rows } = await tx.execute<Activity & { place: string }>(sql`
    select a.id, to_char(a.created_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as at, a.created_by as author_id, m.name as author, a.action, a.entity_type, a.entity_id, a.project_id, a.summary, ${place}::text as place
    from audit_log a left join team_members m on m.organization_id = a.organization_id and m.user_id = a.created_by
    where (a.entity_type in ${text(filter.everywhere)} or (a.entity_type in ${text(filter.assigned)} and a.project_id::text in ${text(filter.projectIds)}))
      ${filter.userId ? sql`and a.created_by = ${filter.userId}` : sql``} ${filter.projectId ? sql`and a.project_id = ${filter.projectId}` : sql``}
      ${after ? sql`and (a.created_at, a.id) < (to_timestamp(0) + ${after[0]}::bigint * interval '1 microsecond', ${after[1]}::uuid)` : sql``}
    order by a.created_at desc, a.id desc limit ${limit + 1}`);
  return rows;
}
