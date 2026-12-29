import { sql } from 'drizzle-orm';
import type { LogFields } from './daily-logs';
import type { Page } from '@/lib/server/page';
import type { Transaction } from './tenant';

export type ListedLog = LogFields & { id: string; status: 'draft' | 'closed'; folio: string | null; activities: string[]; incidents: string[]; photos: number; /** The first of its photos that is ready. */ photo_id: string | null };
export type LogFilter = { project_id: string; from?: string | undefined; to?: string | undefined; type?: string | undefined };

/** The logs of a project, from the latest day. A photo that failed is not counted. */
export async function listLogs(tx: Transaction, { after, limit }: Page, { project_id, from, to, type }: LogFilter): Promise<ListedLog[]> {
  const entries = (kind: string) => sql`(select coalesce(json_agg(e.description order by e.position, e.created_at, e.id), '[]') from daily_log_entries e where e.daily_log_id = l.id and e.kind = ${kind})`;
  const { rows } = await tx.execute<ListedLog>(sql`
    select l.id, l.project_id, l.type, l.log_date::text, l.weather, l.workers_present, l.status, l.folio, ${entries('activity')} as activities, ${entries('incident')} as incidents,
      (select count(*)::int from file_links k join files f on f.id = k.file_id where k.entity_type = 'daily_log' and k.entity_id = l.id and f.status <> 'failed') as photos,
      (select f.id from file_links k join files f on f.id = k.file_id where k.entity_type = 'daily_log' and k.entity_id = l.id and f.status = 'ready' order by f.created_at, f.id limit 1) as photo_id
    from daily_logs l where l.project_id = ${project_id} ${from ? sql`and l.log_date >= ${from}` : sql``} ${to ? sql`and l.log_date <= ${to}` : sql``} ${type ? sql`and l.type = ${type}` : sql``}
      ${after ? sql`and (l.log_date::text, l.id) < (${after[0]}, ${after[1]}::uuid)` : sql``}
    order by l.log_date desc, l.id desc limit ${limit + 1}`);
  return rows;
}
