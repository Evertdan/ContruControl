import { sql } from 'drizzle-orm';
import { filesOf, type LinkedFile } from './files';
import { letterhead } from './quotes';
import type { Transaction } from './tenant';
import type { Letterhead } from '@/lib/server/pdf';

type Payload = Record<string, string | number | boolean | null>;
export type EntryFields = { id: string; kind: string; description: string; payload: Payload };
export type SavedEntry = EntryFields & { version: number; created_by: string; author: string | null };
export type LogFields = { project_id: string; type: string; log_date: string; weather: string; workers_present: number };
/** A clarification of a closed log. Nobody changes or deletes it. */
export type SavedNote = { id: string; body: string; created_by: string; author: string | null; created_at: string };
export type SavedLog = LogFields & { id: string; version: number; created_by: string; status: 'draft' | 'closed'; folio: string | null; entries: SavedEntry[]; photos: LinkedFile[]; closed_at: string | null; closer: string | null; notes: SavedNote[] };
type Owner = { organizationId: string; userId: string };

/** The log with this id or, without it, the daily one of that project and day. It waits for whoever is changing it. */
export async function findLog(tx: Transaction, where: { id: string } | { projectId: string; date: string }, lock = false): Promise<SavedLog | undefined> {
  const { rows } = await tx.execute<Omit<SavedLog, 'entries' | 'photos' | 'notes'>>(sql`
    select id, version, created_by, project_id, type, log_date::text, weather, workers_present, status, folio, to_char(closed_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as closed_at,
      (select name from team_members m where m.organization_id = daily_logs.organization_id and m.user_id = closed_by) as closer from daily_logs
    where ${'id' in where ? sql`id = ${where.id}` : sql`type = 'daily' and project_id = ${where.projectId} and log_date = ${where.date}`} ${lock ? sql`for update` : sql``}`);
  if (!rows[0]) return undefined;
  const entries = await tx.execute<SavedEntry>(sql`
    select e.id, e.kind, e.description, e.payload, e.version, e.created_by, m.name as author
    from daily_log_entries e left join team_members m on m.organization_id = e.organization_id and m.user_id = e.created_by
    where e.daily_log_id = ${rows[0].id} order by e.position, e.created_at, e.id`);
  const notes = await tx.execute<SavedNote>(sql`
    select n.id, n.body, n.created_by, m.name as author, to_char(n.created_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as created_at from daily_log_notes n left join team_members m on m.organization_id = n.organization_id and m.user_id = n.created_by
    where n.daily_log_id = ${rows[0].id} order by n.created_at, n.id`);
  return { ...rows[0], notes: notes.rows, entries: entries.rows, photos: await filesOf(tx, 'daily_log', rows[0].id) };
}

/** False when the id already belongs to something that nobody here can see. */
export async function insertLog(tx: Transaction, { organizationId, userId }: Owner, id: string, log: LogFields): Promise<boolean> {
  const { rowCount } = await tx.execute(sql`
    insert into daily_logs (id, organization_id, created_by, project_id, type, log_date, weather, workers_present)
    values (${id}, ${organizationId}, ${userId}, ${log.project_id}, ${log.type}, ${log.log_date}, ${log.weather}, ${log.workers_present}) on conflict (id) do nothing`);
  return rowCount === 1;
}

export async function updateLog(tx: Transaction, id: string, { weather, workers_present }: Pick<LogFields, 'weather' | 'workers_present'>): Promise<void> {
  await tx.execute(sql`update daily_logs set weather = ${weather}, workers_present = ${workers_present} where id = ${id}`);
}

/** A new entry goes after the ones of the log. False when its id is already taken elsewhere. */
export async function insertEntry(tx: Transaction, { organizationId, userId }: Owner, logId: string, { id, kind, description, payload }: EntryFields): Promise<boolean> {
  const { rowCount } = await tx.execute(sql`
    insert into daily_log_entries (id, organization_id, created_by, daily_log_id, kind, description, payload, position)
    values (${id}, ${organizationId}, ${userId}, ${logId}, ${kind}, ${description}, ${JSON.stringify(payload)}::jsonb, (select coalesce(max(position), 0) + 1 from daily_log_entries where daily_log_id = ${logId}))
    on conflict (id) do nothing`);
  return rowCount === 1;
}

export async function updateEntry(tx: Transaction, { id, description, payload }: EntryFields): Promise<void> {
  await tx.execute(sql`update daily_log_entries set description = ${description}, payload = ${JSON.stringify(payload)}::jsonb where id = ${id}`);
}

export const deleteEntry = async (tx: Transaction, id: string): Promise<void> => void (await tx.execute(sql`delete from daily_log_entries where id = ${id}`));

export async function countPresent(tx: Transaction, projectId: string, date: string): Promise<number> {
  const { rows } = await tx.execute<{ count: number }>(sql`select count(*)::int as count from attendance where project_id = ${projectId} and work_date = ${date} and day_fraction > 0`);
  return rows[0]!.count;
}

/** The open logs that still said what the list did now say what it does. A number that somebody wrote stays. */
export async function followList(tx: Transaction, { projectId, date }: { projectId: string; date: string }, before: number): Promise<void> {
  const present = await countPresent(tx, projectId, date);
  if (present !== before) await tx.execute(sql`update daily_logs set workers_present = ${present} where project_id = ${projectId} and log_date = ${date} and status = 'draft' and workers_present = ${before}`);
}

export async function namesOf(tx: Transaction, table: 'employees' | 'materials', ids: string[]): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const { rows } = await tx.execute<{ id: string; name: string }>(sql`select id, name from ${sql.identifier(table)} where id = any(${sql.param(ids)}::uuid[])`);
  return new Map(rows.map(({ id, name }) => [id, name]));
}

/** The logs of the last days, for the phone. */
export async function logsAfter(tx: Transaction, after: string, limit: number, days: number, projectIds?: string[]): Promise<string[]> {
  const { rows } = await tx.execute<{ id: string }>(sql`
    select id from daily_logs where id > ${after}::uuid and (log_date > current_date - ${days}::int or updated_at > now() - ${days}::int * interval '1 day')
      ${projectIds ? sql`and project_id = any(${sql.param(projectIds)}::uuid[])` : sql``} order by id limit ${limit}`);
  return rows.map(({ id }) => id);
}

/** Whether the last change of each of these data came from the queue of this phone. The rows of one transaction have the same time. */
export async function changedByPhone(tx: Transaction, logId: string, names: string[], { userId, deviceId }: { userId: string; deviceId: string }): Promise<boolean> {
  const { rows } = await tx.execute<{ count: number }>(sql`
    select count(*)::int as count from unnest(${sql.param(names)}::text[]) name
      cross join lateral (select created_by, created_at from audit_log where entity_type = 'daily_log' and entity_id = ${logId} and jsonb_exists(changes, name) order by created_at desc limit 1) a
    where a.created_by = ${userId} and exists (select 1 from sync_operations o where o.user_id = ${userId} and o.device_id = ${deviceId} and o.created_at = a.created_at)`);
  return rows[0]!.count === names.length;
}

/**
 * Who changed each of these data last, by `weather`, `workers_present` or the id of the entry. It leaves out what the
 * history does not explain: the list of the day also moves the number of people, and nobody wrote that number.
 */
export async function lastChanges(tx: Transaction, logId: string, names: string[]): Promise<Record<string, { name: string | null; at: string }>> {
  const { rows } = await tx.execute<{ key: string; name: string | null; at: string }>(sql`
    with history as materialized (select h.created_by, h.created_at, h.changes from audit_log h join daily_logs l on l.project_id = h.project_id and l.id = h.entity_id where h.entity_type = 'daily_log' and l.id = ${logId})
    select replace(n.name, 'entry ', '') as key, m.name, to_char(a.created_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as at
    from daily_logs l cross join unnest(${sql.param(names)}::text[]) n(name)
      cross join lateral (select * from history where jsonb_exists(changes, n.name) order by created_at desc limit 1) a
      left join daily_log_entries e on e.daily_log_id = l.id and 'entry ' || e.id = n.name
      left join team_members m on m.organization_id = l.organization_id and m.user_id = a.created_by
    where l.id = ${logId} and case n.name
      when 'weather' then a.changes -> n.name ->> 'to' = l.weather
      -- Once the list moves the number, the two stay equal. It takes two lists to come back to what the person wrote.
      when 'workers_present' then a.changes -> n.name ->> 'to' = l.workers_present::text and not (
        l.workers_present = (select count(*) from attendance t where t.project_id = l.project_id and t.work_date = l.log_date and t.day_fraction > 0)
        and 2 <= (select count(distinct h.created_at) from attendance t join audit_log h on h.entity_id = t.id and h.project_id = t.project_id and h.entity_type = 'attendance'
          where t.project_id = l.project_id and t.work_date = l.log_date and h.created_at > a.created_at))
      else a.created_at = e.updated_at end`);
  return Object.fromEntries(rows.map(({ key, ...change }) => [key, change]));
}

export async function markClosed(tx: Transaction, id: string, userId: string, folio: string): Promise<void> {
  await tx.execute(sql`update daily_logs set status = 'closed', folio = ${folio}, closed_at = now(), closed_by = ${userId} where id = ${id}`);
}

/** False when the id is already taken. */
export async function insertNote(tx: Transaction, { organizationId, userId }: Owner, logId: string, { id, body }: Pick<SavedNote, 'id' | 'body'>): Promise<boolean> {
  const { rowCount } = await tx.execute(sql`insert into daily_log_notes (id, organization_id, created_by, daily_log_id, body) values (${id}, ${organizationId}, ${userId}, ${logId}, ${body}) on conflict (id) do nothing`);
  return rowCount === 1;
}

/** What a document of this project says besides the log. */
export async function findPrintedProject(tx: Transaction, projectId: string): Promise<{ project_name: string; timezone: string; company: Letterhead }> {
  const { rows } = await tx.execute<{ project_name: string; timezone: string; company: Letterhead }>(sql`
    select p.name as project_name, o.timezone, ${letterhead} as company from projects p join organizations o on o.id = p.organization_id where p.id = ${projectId}`);
  return rows[0]!;
}
