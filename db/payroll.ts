import { sql } from 'drizzle-orm';
import type { Page } from '@/lib/server/page';
import type { Kind } from './records';
import type { Transaction } from './tenant';

export type PeriodFields = { project_id: string | null; starts_on: string; ends_on: string };
export type PeriodStatus = 'draft' | 'closed' | 'paid' | 'cancelled';
export type Period = PeriodFields & { id: string; version: number; status: PeriodStatus; project_name: string | null; closed_at: string | null };
const periodFields = sql`p.id, p.version, p.project_id, p.starts_on::text as starts_on, p.ends_on::text as ends_on, p.status, to_char(p.closed_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as closed_at, (select name from projects where id = p.project_id) as project_name`;
export const periods: Kind<PeriodFields> = {
  table: 'payroll_periods',
  entityType: 'payroll_period',
  action: 'payroll.write',
  fields: ['project_id', 'starts_on', 'ends_on'],
  columns: sql`id, version, project_id, starts_on::text as starts_on, ends_on::text as ends_on`,
  messages: { missing: 'No encontramos esta prenómina.', duplicate: 'Esa prenómina ya existe con otros datos.', changed: 'Alguien cambió esta prenómina. Revisa los datos actuales.' },
};

export async function findPeriod(tx: Transaction, id: string, lock = false): Promise<Period | undefined> {
  const { rows } = await tx.execute<Period>(sql`select ${periodFields} from payroll_periods p where p.id = ${id} ${lock ? sql`for update of p` : sql``}`);
  return rows[0];
}

/** `projectIds` leaves out the periods of the whole company and of other projects. */
export type PeriodFilter = { projectIds?: string[] | undefined; project_id?: string | undefined; status?: PeriodStatus | undefined };
/** The latest first. A draft has no total yet: its days can still change. */
export async function listPeriods(tx: Transaction, { after, limit }: Page, { projectIds, project_id, status }: PeriodFilter): Promise<(Period & { people: number | null; net_cents: number | null })[]> {
  const { rows } = await tx.execute<Period & { people: number | null; net_cents: number | null }>(sql`
    select ${periodFields}, case when p.status in ('closed', 'paid') then t.people end as people, case when p.status in ('closed', 'paid') then t.net end as net_cents
    from payroll_periods p, lateral (select count(*)::int as people, coalesce(sum(net_cents), 0)::float8 as net from payroll_items where period_id = p.id) t
    where true ${projectIds ? sql`and p.project_id = any(${sql.param(projectIds)}::uuid[])` : sql``} ${project_id ? sql`and p.project_id = ${project_id}` : sql``} ${status ? sql`and p.status = ${status}` : sql``}
      ${after ? sql`and (p.ends_on::text, p.id) < (${after[0]}, ${after[1]}::uuid)` : sql``}
    order by p.ends_on desc, p.id desc limit ${limit + 1}`);
  return rows;
}

export type Unpaid = {
  id: string; employee_id: string; name: string; category: string; project_id: string; budget_category_id: string | null;
  day_fraction: '0' | '0.5' | '1'; overtime_hours: string; daily_wage_cents: number; overtime_rate_cents: number;
};
type Scope = { projectId?: string | undefined; projectIds?: string[] | undefined; employeeId?: string | undefined; from?: string | undefined; to?: string | undefined };
/** The days in lists that no period has paid. */
export async function unpaidDays(tx: Transaction, { projectId, projectIds, employeeId, from, to }: Scope): Promise<Unpaid[]> {
  const { rows } = await tx.execute<Unpaid>(sql`
    select a.id, a.employee_id, e.name, e.category, a.project_id, a.budget_category_id, trim_scale(a.day_fraction)::text as day_fraction, trim_scale(a.overtime_hours)::text as overtime_hours,
      a.daily_wage_cents::float8 as daily_wage_cents, a.overtime_rate_cents::float8 as overtime_rate_cents
    from attendance a join employees e on e.id = a.employee_id
    where a.payroll_item_id is null ${projectIds ? sql`and a.project_id = any(${sql.param(projectIds)}::uuid[])` : sql``} ${projectId ? sql`and a.project_id = ${projectId}` : sql``} ${employeeId ? sql`and a.employee_id = ${employeeId}` : sql``} ${from ? sql`and a.work_date >= ${from}` : sql``} ${to ? sql`and a.work_date <= ${to}` : sql``}
    order by lower(e.name), e.id, a.work_date, a.id`);
  return rows;
}

/** What these workers still owe, from the oldest advance. */
export async function openAdvances(tx: Transaction, ids: string[]): Promise<{ id: string; employee_id: string; pending_cents: number }[]> {
  if (ids.length === 0) return [];
  const { rows } = await tx.execute<{ id: string; employee_id: string; pending_cents: number }>(sql`
    select id, employee_id, (amount_cents - recovered_cents)::float8 as pending_cents from salary_advances
    where employee_id = any(${sql.param(ids)}::uuid[]) and cancelled_at is null and recovered_cents < amount_cents order by given_on, created_at, id`);
  return rows;
}
