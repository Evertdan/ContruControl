import { sql } from 'drizzle-orm';
import type { Transaction } from './tenant';

type Payload = Record<string, string | number | boolean | null>;
export type EntryFields = { id: string; kind: string; description: string; payload: Payload };
export type SavedEntry = EntryFields & { version: number; created_by: string; author: string | null };
export type LogFields = { project_id: string; type: string; log_date: string; weather: string; workers_present: number };
export type SavedLog = LogFields & { id: string; version: number; created_by: string; status: 'draft' | 'closed'; folio: string | null; entries: SavedEntry[] };
type Owner = { organizationId: string; userId: string };

/** The log with this id or, without it, the daily one of that project and day. It waits for whoever is changing it. */
export async function findLog(tx: Transaction, where: { id: string } | { projectId: string; date: string }, lock = false): Promise<SavedLog | undefined> {
  const { rows } = await tx.execute<Omit<SavedLog, 'entries'>>(sql`
    select id, version, created_by, project_id, type, log_date::text, weather, workers_present, status, folio from daily_logs
    where ${'id' in where ? sql`id = ${where.id}` : sql`type = 'daily' and project_id = ${where.projectId} and log_date = ${where.date}`} ${lock ? sql`for update` : sql``}`);
  if (!rows[0]) return undefined;
  const entries = await tx.execute<SavedEntry>(sql`
    select e.id, e.kind, e.description, e.payload, e.version, e.created_by, m.name as author
    from daily_log_entries e left join team_members m on m.organization_id = e.organization_id and m.user_id = e.created_by
    where e.daily_log_id = ${rows[0].id} order by e.position, e.created_at, e.id`);
  return { ...rows[0], entries: entries.rows };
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

export async function namesOf(tx: Transaction, ids: string[]): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const list = sql`any(${sql.param(ids)}::uuid[])`;
  const { rows } = await tx.execute<{ id: string; name: string }>(sql`select id, name from employees where id = ${list} union all select id, name from materials where id = ${list}`);
  return new Map(rows.map(({ id, name }) => [id, name]));
}
