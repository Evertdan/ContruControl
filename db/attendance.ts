import { sql, type SQL } from 'drizzle-orm';
import { wageOn } from './employees';
import type { Transaction } from './tenant';

type Fraction = '0' | '0.5' | '1';
export type DayFields = { day_fraction: Fraction; entry_time: string | null; exit_time: string | null; overtime_hours: string; budget_category_id: string | null; is_holiday: boolean };
/** Never with its wage: whoever takes the list does not see it. */
export type SavedDay = DayFields & { id: string; version: number; is_paid: boolean };
export type ListedWorker = { employee_id: string; name: string; category: string; status: string; pays_overtime: boolean; /** Days in other projects. */ elsewhere: string; saved: SavedDay | null };
type List = { projectId: string; date: string };

/** Whether the worker `e` still was in the company and in the project of the stay `p`. */
const wasThere = (date: string) => sql`(e.terminated_on is null or e.terminated_on >= ${date}) and (p.removed_at is null or (p.removed_at at time zone (select timezone from organizations where id = e.organization_id))::date >= ${date})`;
/** Who has to be in the list of that day: who was in the project, still worked in the company, or already is in the list. */
export async function listDay(tx: Transaction, { projectId, date }: List): Promise<ListedWorker[]> {
  const { rows } = await tx.execute<ListedWorker>(sql`
    select e.id as employee_id, e.name, e.category, e.status, e.pays_overtime,
      (select trim_scale(coalesce(sum(day_fraction), 0))::text from attendance where employee_id = e.id and work_date = ${date} and project_id <> ${projectId}) as elsewhere,
      case when a.id is not null then json_build_object('id', a.id, 'version', a.version, 'is_paid', a.payroll_item_id is not null, 'day_fraction', trim_scale(a.day_fraction)::text,
        'entry_time', to_char(a.entry_time, 'HH24:MI'), 'exit_time', to_char(a.exit_time, 'HH24:MI'), 'overtime_hours', trim_scale(a.overtime_hours)::text, 'budget_category_id', a.budget_category_id, 'is_holiday', a.is_holiday) end as saved
    from employees e left join attendance a on a.employee_id = e.id and a.project_id = ${projectId} and a.work_date = ${date}
    where a.id is not null or exists (select 1 from employee_projects p where p.employee_id = e.id and p.project_id = ${projectId} and ${wasThere(date)})
    order by lower(e.name), e.id`);
  return rows;
}

export type DayCount = { expected: number; present: number; /** Null until the list is taken. */ absent: string[] | null; on_holiday: number };
/** What the lists of that day say, with the people of `listDay`: all the projects in one query, because planning it is what takes the time. */
export async function countDays(tx: Transaction, projectIds: string[], date: string): Promise<Map<string, DayCount>> {
  if (projectIds.length === 0) return new Map();
  const asked = sql`any(${sql.param(projectIds)}::uuid[])`;
  const { rows } = await tx.execute<DayCount & { id: string }>(sql`
    select l.project_id as id, count(*)::int as expected, (count(*) filter (where a.day_fraction > 0))::int as present, (count(*) filter (where a.day_fraction = 0 and a.is_holiday))::int as on_holiday,
      case when count(a.id) > 0 then coalesce(json_agg(e.name order by lower(e.name), e.id) filter (where a.day_fraction = 0 and not a.is_holiday), '[]') end as absent
    from (select project_id, employee_id from attendance where project_id = ${asked} and work_date = ${date}
      union select p.project_id, p.employee_id from employee_projects p join employees e on e.id = p.employee_id where p.project_id = ${asked} and ${wasThere(date)}) l
      join employees e on e.id = l.employee_id left join attendance a on a.employee_id = l.employee_id and a.project_id = l.project_id and a.work_date = ${date}
    group by l.project_id`);
  return new Map(rows.map(({ id, ...day }) => [id, day]));
}

/** In a fixed order, so two lists with the same people wait for each other instead of blocking. */
export async function lockEmployees(tx: Transaction, ids: string[]): Promise<void> {
  await tx.execute(sql`select 1 from employees where id = any(${sql.param(ids)}::uuid[]) order by id for update`);
}

type Owner = List & { organizationId: string; userId: string };
/** The extra hour of a day when the worker had none is the current one: hours that were worked are never free. */
const rateOf = (worker: SQL, date: SQL) => sql`coalesce(${wageOn(worker, date, 'overtime_rate_cents')}, (select e.overtime_rate_cents from employees e where e.id = ${worker} and e.pays_overtime), 0)`;
/** With the wage that the worker had that day, which stays although it changes later. */
export async function addDay(tx: Transaction, { organizationId, userId, projectId, date }: Owner, employeeId: string, day: DayFields): Promise<string> {
  const { rows } = await tx.execute<{ id: string }>(sql`
    insert into attendance (id, organization_id, created_by, employee_id, project_id, work_date, day_fraction, entry_time, exit_time, overtime_hours, budget_category_id, is_holiday, daily_wage_cents, overtime_rate_cents)
    select gen_random_uuid(), ${organizationId}, ${userId}, id, ${projectId}, ${date}, ${day.day_fraction}::numeric, ${day.entry_time}::time, ${day.exit_time}::time, ${day.overtime_hours}::numeric, ${day.budget_category_id}::uuid, ${day.is_holiday},
      -- Without a history, whoever was registered by the previous version while this one was being installed.
      coalesce(${wageOn(sql`employees.id`, sql`${date}::date`, 'daily_wage_cents')}, daily_wage_cents), ${rateOf(sql`employees.id`, sql`${date}::date`)}
    from employees where id = ${employeeId} returning id`);
  return rows[0]!.id;
}

/** The wage of that day does not change. The overtime rate is only taken now if that day had none. */
export async function changeDay(tx: Transaction, id: string, day: DayFields): Promise<void> {
  await tx.execute(sql`
    update attendance set day_fraction = ${day.day_fraction}::numeric, entry_time = ${day.entry_time}::time, exit_time = ${day.exit_time}::time, overtime_hours = ${day.overtime_hours}::numeric, budget_category_id = ${day.budget_category_id}::uuid, is_holiday = ${day.is_holiday},
      overtime_rate_cents = case when overtime_rate_cents = 0 then ${rateOf(sql`attendance.employee_id`, sql`attendance.work_date`)} else overtime_rate_cents end
    where id = ${id}`);
}

/** Who changed each one last and, if it came from a queue, from which phone. The rows of one transaction have the same time. */
export type Author = { user_id: string; device_id: string | null; name: string | null; at: string };
export async function lastAuthors(tx: Transaction, ids: string[]): Promise<Map<string, Author>> {
  if (ids.length === 0) return new Map();
  const { rows } = await tx.execute<{ id: string } & Author>(sql`
    select t.id, a.created_by as user_id, m.name, to_char(a.created_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as at,
      (select o.device_id from sync_operations o where o.organization_id = t.organization_id and o.created_at = t.updated_at and o.user_id = a.created_by limit 1) as device_id
    from attendance t join audit_log a on a.organization_id = t.organization_id and a.created_at = t.updated_at and a.entity_id = t.id
      left join team_members m on m.organization_id = a.organization_id and m.user_id = a.created_by
    where t.id = any(${sql.param(ids)}::uuid[])`);
  return new Map(rows.map(({ id, ...author }) => [id, author]));
}

/** For the phones: the people of each project, and the lists of the last days. Without wages. */
export type SyncedCrew = { id: string; employees: { employee_id: string; name: string; category: string; pays_overtime: boolean; status: string }[] };
export async function readCrews(tx: Transaction, projectIds: string[]): Promise<SyncedCrew[]> {
  const { rows } = await tx.execute<SyncedCrew>(sql`
    select p.id, coalesce((select json_agg(json_build_object('employee_id', e.id, 'name', e.name, 'category', e.category, 'pays_overtime', e.pays_overtime, 'status', e.status) order by lower(e.name), e.id)
      from employee_projects a join employees e on e.id = a.employee_id where a.project_id = p.id and a.removed_at is null and e.status <> 'terminated'), '[]') as employees
    from projects p where p.id = any(${sql.param(projectIds)}::uuid[])`);
  return rows;
}

/** The projects where these workers are or were: the phones there also need to know that someone left. */
export async function projectsOfEmployees(tx: Transaction, ids: string[]): Promise<string[]> {
  if (ids.length === 0) return [];
  const { rows } = await tx.execute<{ id: string }>(sql`select distinct project_id as id from employee_projects where employee_id = any(${sql.param(ids)}::uuid[])`);
  return rows.map(({ id }) => id);
}

const within = (projectIds?: string[]) => (projectIds ? sql`and project_id = any(${sql.param(projectIds)}::uuid[])` : sql``);
export async function daysAfter(tx: Transaction, after: string, limit: number, days: number, projectIds?: string[]): Promise<string[]> {
  const { rows } = await tx.execute<{ id: string }>(sql`
    select id from attendance where id > ${after}::uuid and (work_date > current_date - ${days}::int or updated_at > now() - ${days}::int * interval '1 day') ${within(projectIds)} order by id limit ${limit}`);
  return rows.map(({ id }) => id);
}

export type SyncedDay = SavedDay & { project_id: string; work_date: string; employee_id: string; name: string; category: string; pays_overtime: boolean };
export async function readDays(tx: Transaction, ids: string[], projectIds?: string[]): Promise<SyncedDay[]> {
  if (ids.length === 0) return [];
  const { rows } = await tx.execute<SyncedDay>(sql`
    select a.id, a.version, a.project_id, a.work_date::text as work_date, a.employee_id, e.name, e.category, e.pays_overtime, a.payroll_item_id is not null as is_paid, trim_scale(a.day_fraction)::text as day_fraction,
      to_char(a.entry_time, 'HH24:MI') as entry_time, to_char(a.exit_time, 'HH24:MI') as exit_time, trim_scale(a.overtime_hours)::text as overtime_hours, a.budget_category_id, a.is_holiday
    from attendance a join employees e on e.id = a.employee_id where a.id = any(${sql.param(ids)}::uuid[]) ${within(projectIds)}`);
  return rows;
}

export type Span = { from: string; to: string };
type Missing = Span & { projectId?: string };
export type MissingDay = { employee_id: string; name: string; category: string; day: string };
/**
 * The working days, up to today, when somebody who had to be in a list is in none. An absence is in the
 * list, so it does not count. A list of any project is enough. Monday to Saturday.
 */
export async function missingDays(tx: Transaction, { projectId, from, to }: Missing): Promise<MissingDay[]> {
  const { rows } = await tx.execute<MissingDay>(sql`
    select distinct e.id as employee_id, e.name, e.category, d::date::text as day
    from employee_projects a join employees e on e.id = a.employee_id join projects p on p.id = a.project_id join organizations o on o.id = a.organization_id
      cross join generate_series(${from}::date, ${to}::date, interval '1 day') d
    where extract(isodow from d) < 7 and d::date <= (now() at time zone o.timezone)::date and d::date >= (a.created_at at time zone o.timezone)::date
      and (a.removed_at is null or d::date <= (a.removed_at at time zone o.timezone)::date) and (e.terminated_on is null or d::date <= e.terminated_on)
      and (p.status = 'active' or d::date <= (p.status_changed_at at time zone o.timezone)::date) ${projectId ? sql`and p.id = ${projectId}` : sql``}
      and not exists (select 1 from attendance t where t.employee_id = e.id and t.work_date = d::date)
    order by day, employee_id`);
  return rows;
}

/** The hours of these workers in every project, for the limits of a week. */
export async function hoursBetween(tx: Transaction, ids: string[], { from, to }: Span): Promise<{ employee_id: string; date: string; day_fraction: Fraction; overtime_hours: string }[]> {
  const { rows } = await tx.execute<{ employee_id: string; date: string; day_fraction: Fraction; overtime_hours: string }>(sql`
    select employee_id, work_date::text as date, trim_scale(day_fraction)::text as day_fraction, trim_scale(overtime_hours)::text as overtime_hours
    from attendance where employee_id = any(${sql.param(ids)}::uuid[]) and work_date between ${from} and ${to}`);
  return rows;
}

type Period = Span & { projectId?: string; employeeId?: string; projectIds?: string[] };
export type PeriodDay = SyncedDay & { project_name: string };
export async function listPeriod(tx: Transaction, { projectId, employeeId, projectIds, from, to }: Period): Promise<PeriodDay[]> {
  const { rows } = await tx.execute<{ id: string; project_name: string }>(sql`
    select a.id, p.name as project_name from attendance a join projects p on p.id = a.project_id
    where a.work_date between ${from} and ${to} ${projectId ? sql`and a.project_id = ${projectId}` : sql``} ${employeeId ? sql`and a.employee_id = ${employeeId}` : sql``} ${within(projectIds)}
    order by a.work_date desc, a.id`);
  const days = new Map((await readDays(tx, rows.map(({ id }) => id))).map((one) => [one.id, one]));
  return rows.map(({ id, project_name }) => ({ ...days.get(id)!, project_name }));
}
