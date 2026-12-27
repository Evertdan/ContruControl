import { sql } from 'drizzle-orm';
import type { Page } from '@/lib/server/page';
import type { PhotoDetails } from './files';
import type { Transaction } from './tenant';

export type ProjectPhoto = {
  id: string; description: string | null; place: string | null; latitude: number | null; longitude: number | null; budget_category_id: string | null; category: string | null;
  /** The day at the site, and the moment if the phone knew it. */
  day: string; taken_at: string | null; author: string | null; width: number; height: number;
  /** The log that has the photo or, for one of the gallery, the one of that day. */
  daily_log_id: string | null;
};
export type PhotoFilter = { project_id: string; from?: string | undefined; to?: string | undefined; budget_category_id?: string | undefined };

/** The photos of a project from the latest: those of its logs and those added straight to its gallery. */
export async function listPhotos(tx: Transaction, { after, limit }: Page, { project_id, from, to, budget_category_id }: PhotoFilter): Promise<(ProjectPhoto & { place_in_list: string })[]> {
  const { rows } = await tx.execute<ProjectPhoto & { place_in_list: string }>(sql`
    with photos as (
      select f.id, k.description, k.place, f.latitude::float8 as latitude, f.longitude::float8 as longitude, k.budget_category_id, f.width, f.height, f.created_by, l.id as log_id,
        coalesce((f.captured_at at time zone o.timezone)::date, l.log_date, (f.created_at at time zone o.timezone)::date)::text as day,
        to_char(f.captured_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as taken_at, to_char(coalesce(f.captured_at, f.created_at) at time zone 'utc', 'YYYY-MM-DD HH24:MI:SS.US') as moment
      from file_links k join files f on f.id = k.file_id join organizations o on o.id = k.organization_id
      left join daily_logs l on k.entity_type = 'daily_log' and l.id = k.entity_id
      where f.status = 'ready' and f.mime_type like 'image/%' and ((k.entity_type = 'project' and k.entity_id = ${project_id}) or l.project_id = ${project_id})
    )
    select p.id, p.description, p.place, p.latitude, p.longitude, p.budget_category_id, c.name as category, p.day, p.taken_at, p.width, p.height, p.day || ' ' || p.moment as place_in_list,
      (select name from team_members m where m.user_id = p.created_by) as author,
      coalesce(p.log_id, (select id from daily_logs where project_id = ${project_id} and type = 'daily' and log_date::text = p.day)) as daily_log_id
    from photos p left join budget_categories c on c.id = p.budget_category_id
    where true ${from ? sql`and p.day >= ${from}` : sql``} ${to ? sql`and p.day <= ${to}` : sql``} ${budget_category_id ? sql`and p.budget_category_id = ${budget_category_id}` : sql``}
      ${after ? sql`and (p.day || ' ' || p.moment, p.id) < (${after[0]}, ${after[1]}::uuid)` : sql``}
    order by place_in_list desc, p.id desc limit ${limit + 1}`);
  return rows;
}

/** The budget lines of a project, only by name: who works at the site sees no amounts. */
export async function categoryNames(tx: Transaction, projectId: string): Promise<{ id: string; name: string }[]> {
  return (await tx.execute<{ id: string; name: string }>(sql`select id, name from budget_categories where project_id = ${projectId} order by position, name`)).rows;
}

export const isCategoryOf = async (tx: Transaction, projectId: string, { budget_category_id: id }: PhotoDetails): Promise<boolean> =>
  !id || (await tx.execute(sql`select 1 from budget_categories where id = ${id} and project_id = ${projectId}`)).rows.length === 1;
