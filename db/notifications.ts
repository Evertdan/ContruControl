import { sql } from 'drizzle-orm';
import { AppError } from '@/core/shared/errors';
import type { EntityType } from '@/core/shared/permissions';
import type { Page } from '@/lib/server/page';
import { isInUse } from './push';
import { addTask } from './tasks';
import type { Transaction } from './tenant';

export const noticeTypes = ['receivables', 'approvals', 'projects', 'stock', 'attendance', 'equipment'] as const;
/** Of the account itself: they reach whoever must know, in the app and by email, whatever they chose. */
const ofAccount = 'account';
export type NoticeType = (typeof noticeTypes)[number] | typeof ofAccount;
/** What each person wants to hear, and where. They are of the person, not of a company. Who never chose hears everything. */
export type Preferences = { types: (typeof noticeTypes)[number][]; push: boolean; email: boolean };
export async function preferencesOf(tx: Transaction, userId: string): Promise<Preferences> {
  const { rows } = await tx.execute<Preferences>(sql`select notification_types as types, push_notifications as push, email_notifications as email from user_settings where user_id = ${userId}`);
  return rows[0] ?? { types: [...noticeTypes], push: true, email: true };
}

/** Only what is given, so two changes at the same time do not undo each other. Somebody without a profile takes the name that the company gave them. */
export async function savePreferences(tx: Transaction, userId: string, { types, push, email }: Partial<Preferences>): Promise<void> {
  const [chosen, rings, writes] = [sql`${types ? JSON.stringify(types) : null}::jsonb`, sql`${push ?? null}::boolean`, sql`${email ?? null}::boolean`];
  await tx.execute(sql`
    insert into user_settings as u (user_id, name, notification_types, push_notifications, email_notifications)
    values (${userId}, coalesce((select coalesce(name, email) from team_members where user_id = ${userId} limit 1), ''), coalesce(${chosen}, ${JSON.stringify(noticeTypes)}::jsonb), coalesce(${rings}, true), coalesce(${writes}, true))
    on conflict (user_id) do update set notification_types = coalesce(${chosen}, u.notification_types), push_notifications = coalesce(${rings}, u.push_notifications), email_notifications = coalesce(${writes}, u.email_notifications), updated_at = now()`);
}

export type Notice = {
  organizationId: string;
  /** Who receives it. */
  userId: string;
  type: NoticeType;
  severity: 'critical' | 'warning' | 'info';
  title: string;
  body: string;
  entityType: EntityType | 'account';
  entityId: string;
  /** What makes this notice unique for the record: the same one is never sent twice. */
  period: string;
  hasOwnMail?: true; // whoever leaves it also asks for another email
};

/** Asks for the sound in their phones, if they have any, and for the email. */
async function ring(tx: Transaction, organizationId: string, userId: string, noticeIds: string[], isOfAccount = false, hasOwnMail = false): Promise<void> {
  if (noticeIds.length === 0) return;
  const { rows } = await tx.execute<{ id: string }>(sql`select id from push_subscriptions where user_id = ${userId} and ${isInUse}`);
  for (const { id } of rows) await addTask(tx, 'notification.push', { organizationId, userId, deviceId: id, noticeIds });
  if (!hasOwnMail && (isOfAccount || (await preferencesOf(tx, userId)).email)) await addTask(tx, 'notification.mail', { organizationId, userId, noticeIds });
}

/** Where to write to somebody who still works here and wants the emails, or must receive them. */
export async function mailboxOf(tx: Transaction, userId: string, isOfAccount: boolean): Promise<{ email: string; company: string } | undefined> {
  if (!isOfAccount && !(await preferencesOf(tx, userId)).email) return undefined;
  return (await tx.execute<{ email: string; company: string }>(sql`select m.email, o.name as company from team_members m join organizations o on o.id = m.organization_id where m.user_id = ${userId} and m.status = 'active'`)).rows[0];
}

/** Of these, the ones that the person has not read and that did not end. */
export async function unreadAmong(tx: Transaction, userId: string, ids: string[]): Promise<{ id: string; title: string; body: string | null; is_of_account: boolean }[]> {
  const { rows } = await tx.execute<{ id: string; title: string; body: string | null; is_of_account: boolean }>(sql`
    select id, title, body, type = ${ofAccount} as is_of_account from notifications where user_id = ${userId} and id = any(${sql.param(ids)}::uuid[]) and read_at is null and resolved_at is null order by severity, created_at desc, id`);
  return rows;
}

/** Leaves a notice for one person, unless they silenced its type, in the transaction of what caused it. */
export async function notify(tx: Transaction, { organizationId, userId, type, severity, title, body, entityType, entityId, period, hasOwnMail }: Notice): Promise<void> {
  if (type !== ofAccount && !(await preferencesOf(tx, userId)).types.includes(type)) return;
  const { rows } = await tx.execute<{ id: string }>(sql`
    insert into notifications (id, organization_id, created_by, user_id, type, severity, title, body, entity_type, entity_id, dedupe_key)
    values (${crypto.randomUUID()}, ${organizationId}, 'system', ${userId}, ${type}, ${severity}, ${title}, ${body}, ${entityType}, ${entityId}, ${`${type}:${entityType}:${entityId}:${period}`})
    on conflict (organization_id, user_id, dedupe_key) do nothing returning id`);
  await ring(tx, organizationId, userId, rows.map(({ id }) => id), type === ofAccount, hasOwnMail);
}

export type Watch = Omit<Notice, 'organizationId' | 'userId'>;
/** All that a person is told by watching the data. One that is already there only follows the data: read or not, it is not told again. One that ended and starts again is news. */
export async function saveWatched(tx: Transaction, { organizationId, userId }: { organizationId: string; userId: string }, notices: Watch[]): Promise<void> {
  const rows = notices.map((one) => ({ ...one, key: `watch:${one.entityType}:${one.entityId}:${one.period}` }));
  await tx.execute(sql`
    update notifications set resolved_at = now()
    where user_id = ${userId} and dedupe_key like 'watch:%' and resolved_at is null and dedupe_key <> all(${sql.param(rows.map(({ key }) => key))}::text[])`);
  if (rows.length === 0) return;
  const { rows: saved } = await tx.execute<{ id: string; type: NoticeType; is_new: boolean }>(sql`
    insert into notifications (id, organization_id, created_by, user_id, type, severity, title, body, entity_type, entity_id, dedupe_key)
    select gen_random_uuid(), ${organizationId}, 'system', ${userId}, n.type, n.severity, n.title, n.body, n."entityType", n."entityId", n.key
    from jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) as n(type text, severity text, title text, body text, "entityType" text, "entityId" uuid, key text)
    on conflict (organization_id, user_id, dedupe_key) do update set resolved_at = null, title = excluded.title, body = excluded.body,
      read_at = case when notifications.resolved_at is null then notifications.read_at end, created_at = case when notifications.resolved_at is null then notifications.created_at else now() end
    where notifications.resolved_at is not null or (notifications.title, notifications.body) is distinct from (excluded.title, excluded.body)
    returning id, type, created_at = now() as is_new`);
  // Apart, so an email that nobody can refuse does not carry what they silenced.
  for (const isOfAccount of [false, true]) await ring(tx, organizationId, userId, saved.filter((one) => one.is_new && (one.type === ofAccount) === isOfAccount).map(({ id }) => id), isOfAccount);
}

export const inboxViews = ['all', 'critical', 'to_approve'] as const;
export type InboxNotice = { id: string; type: NoticeType; severity: Notice['severity']; title: string; body: string | null; entity_type: Notice['entityType'] | null; entity_id: string | null; /** Of a budget category, whose screen is inside its project. */ project_id: string | null; is_read: boolean; created_at: string };
const isOpen = (userId: string) => sql`user_id = ${userId} and resolved_at is null`;
const at = sql`to_char(created_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
const isTime = (text: string) => /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(text) && !Number.isNaN(Date.parse(text));

/** The newest first. The ones that ended by themselves are not here: there is nothing left to do. */
export async function listNotices(tx: Transaction, userId: string, { after, limit }: Page, view: (typeof inboxViews)[number]): Promise<InboxNotice[]> {
  if (after && !isTime(after[0])) throw new AppError('VALIDATION_FAILED', 'No pudimos leer esta lista. Vuelve a abrirla.');
  const views = { all: sql`true`, critical: sql`severity = 'critical'`, to_approve: sql`type = 'approvals' and dedupe_key like 'watch:%'` };
  const { rows } = await tx.execute<InboxNotice>(sql`
    select id, type, severity, title, body, entity_type, entity_id, case when entity_type = 'budget_category' then (select c.project_id from budget_categories c where c.id = entity_id) end as project_id, read_at is not null as is_read, ${at} as created_at from notifications
    where ${isOpen(userId)} and ${views[view]} ${after ? sql`and (notifications.created_at, id) < (${after[0]}::timestamptz, ${after[1]}::uuid)` : sql``}
    order by notifications.created_at desc, id desc limit ${limit + 1}`);
  return rows;
}

export async function countUnread(tx: Transaction, userId: string): Promise<number> {
  return (await tx.execute<{ count: number }>(sql`select count(*)::int as count from notifications where ${isOpen(userId)} and read_at is null`)).rows[0]!.count;
}

/** One of theirs, or all until a moment: what arrived later was not on the screen. Answers whether the one asked for exists. */
export async function markRead(tx: Transaction, userId: string, which: { id: string } | { until: string }): Promise<boolean> {
  const { rowCount } = await tx.execute(sql`
    update notifications set read_at = coalesce(read_at, now()) where user_id = ${userId} and ${'id' in which ? sql`id = ${which.id}` : sql`created_at <= ${which.until}::timestamptz and read_at is null`}`);
  return rowCount! > 0;
}
