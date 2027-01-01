import { sql } from 'drizzle-orm';
import type { Page } from '@/lib/server/page';
import type { Transaction } from './tenant';

export const eventTypes = ['usage', 'fuel', 'failure', 'maintenance', 'assignment'] as const;
export type HistoryLine = {
  id: string; type: (typeof eventTypes)[number]; occurred_on: string; until_on: string | null; author: string | null; /** Without a name when it is out of reach. */ project: string | null; is_elsewhere: boolean;
  hours: string | null; liters: string | null; meter_value: string | null; description: string | null; service_type: string | null; failure_type: string | null; severity: string | null; resolution: string | null; photo_count: number;
  /** What it cost today: the one of its expense, also if somebody corrected it. */ cost_cents: number; expense: { id: string; folio: string; status: string } | null;
  voided_at: string | null; voider: string | null; void_reason: string | null; /** The only one that can be voided. */ is_last_use: boolean;
};
/** The expense that an event left, or the last one that corrected it. */
const expense = sql`left join lateral (
  with recursive chain as (
    select id, folio, status, total_cents, occurred_on, 1 as step from transactions where source_type = 'equipment_event' and source_id = e.id
    union all select t.id, t.folio, t.status, t.total_cents, t.occurred_on, step + 1 from transactions t join chain on t.replaces_id = chain.id)
  select * from chain order by step desc limit 1) x on true`;

/** Everything that happened to a machine, the latest first. `projectIds` limits the names of the projects. */
export async function historyOfEquipment(tx: Transaction, equipmentId: string, { after, limit }: Page, { type, projectIds }: { type?: HistoryLine['type'] | undefined; projectIds?: string[] | undefined }): Promise<(HistoryLine & { place: string })[]> {
  const place = sql`(e.occurred_on::text || to_char(e.created_at at time zone 'utc', ' YYYY-MM-DD HH24:MI:SS.US')) collate "C"`;
  const { rows } = await tx.execute<HistoryLine & { place: string }>(sql`
    select e.id, e.type, e.occurred_on::text as occurred_on, e.until_on::text as until_on, (select name from team_members t where t.user_id = e.created_by limit 1) as author, p.name as project, (e.project_id is not null and p.id is null) as is_elsewhere,
      trim_scale(e.hours)::text as hours, trim_scale(e.liters)::text as liters, trim_scale(e.meter_value)::text as meter_value, e.description, e.service_type, e.failure_type, e.severity, e.resolution,
      (select count(*) from file_links l where l.entity_type = 'equipment_event' and l.entity_id = e.id)::int as photo_count,
      (case when e.voided_at is not null then 0 when x.id is null then e.cost_cents when x.status in ('approved', 'pending') then x.total_cents else 0 end)::float8 as cost_cents,
      case when x.id is not null then json_build_object('id', x.id, 'folio', x.folio, 'status', x.status) end as expense, ${place} as place,
      to_char(e.voided_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as voided_at, (select name from team_members t where t.user_id = e.voided_by limit 1) as voider, e.void_reason,
      e.id is not distinct from (select id from equipment_events u where u.equipment_id = ${equipmentId} and u.type = 'usage' and u.voided_at is null order by u.meter_value desc nulls last, u.id limit 1) as is_last_use
    from equipment_events e left join projects p on p.id = e.project_id ${projectIds ? sql`and p.id = any(${sql.param(projectIds)}::uuid[])` : sql``} ${expense}
    where e.equipment_id = ${equipmentId} ${type ? sql`and e.type = ${type}` : sql``} ${after ? sql`and (${place}, e.id) < (${after[0]}, ${after[1]}::uuid)` : sql``}
    order by ${place} desc, e.id desc limit ${limit + 1}`);
  return rows;
}

/** What its fuel, its services and its repairs cost this month, without what nobody approved yet. */
export async function spentThisMonth(tx: Transaction, equipmentId: string, organizationId: string): Promise<number> {
  const { rows } = await tx.execute<{ cents: number }>(sql`
    select coalesce(sum(x.total_cents), 0)::float8 as cents from equipment_events e ${expense}
    where e.equipment_id = ${equipmentId} and x.status = 'approved' and date_trunc('month', x.occurred_on) = (select date_trunc('month', (now() at time zone timezone)::date) from organizations where id = ${organizationId})`);
  return rows[0]!.cents;
}
