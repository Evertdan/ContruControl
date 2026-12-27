import { sql } from 'drizzle-orm';
import type { Transaction } from './tenant';

type Fraction = '0' | '0.5' | '1';
export type DayFields = { day_fraction: Fraction; entry_time: string | null; exit_time: string | null; overtime_hours: string; budget_category_id: string | null };
/** Never with its wage: whoever takes the list does not see it. */
export type SavedDay = DayFields & { id: string; version: number; is_paid: boolean };
export type ListedWorker = { employee_id: string; name: string; category: string; status: string; pays_overtime: boolean; /** Days in other projects. */ elsewhere: string; saved: SavedDay | null };
type List = { projectId: string; date: string };

/** Who has to be in the list of that day: who was in the project, still worked in the company, or already is in the list. */
export async function listDay(tx: Transaction, { projectId, date }: List): Promise<ListedWorker[]> {
  const { rows } = await tx.execute<ListedWorker>(sql`
    select e.id as employee_id, e.name, e.category, e.status, e.pays_overtime,
      (select trim_scale(coalesce(sum(day_fraction), 0))::text from attendance where employee_id = e.id and work_date = ${date} and project_id <> ${projectId}) as elsewhere,
      case when a.id is not null then json_build_object('id', a.id, 'version', a.version, 'is_paid', a.payroll_item_id is not null, 'day_fraction', trim_scale(a.day_fraction)::text,
        'entry_time', to_char(a.entry_time, 'HH24:MI'), 'exit_time', to_char(a.exit_time, 'HH24:MI'), 'overtime_hours', trim_scale(a.overtime_hours)::text, 'budget_category_id', a.budget_category_id) end as saved
    from employees e left join attendance a on a.employee_id = e.id and a.project_id = ${projectId} and a.work_date = ${date}
    where a.id is not null or ((e.terminated_on is null or e.terminated_on >= ${date}) and exists (
      select 1 from employee_projects p where p.employee_id = e.id and p.project_id = ${projectId} and (p.removed_at is null or (p.removed_at at time zone (select timezone from organizations where id = e.organization_id))::date >= ${date})))
    order by lower(e.name), e.id`);
  return rows;
}

/** In a fixed order, so two lists with the same people wait for each other instead of blocking. */
export async function lockEmployees(tx: Transaction, ids: string[]): Promise<void> {
  await tx.execute(sql`select 1 from employees where id = any(${sql.param(ids)}::uuid[]) order by id for update`);
}

type Owner = List & { organizationId: string; userId: string };
/** With the wage that the worker has now, which stays although it changes later. */
export async function addDay(tx: Transaction, { organizationId, userId, projectId, date }: Owner, employeeId: string, day: DayFields): Promise<string> {
  const { rows } = await tx.execute<{ id: string }>(sql`
    insert into attendance (id, organization_id, created_by, employee_id, project_id, work_date, day_fraction, entry_time, exit_time, overtime_hours, budget_category_id, daily_wage_cents, overtime_rate_cents)
    select gen_random_uuid(), ${organizationId}, ${userId}, id, ${projectId}, ${date}, ${day.day_fraction}::numeric, ${day.entry_time}::time, ${day.exit_time}::time, ${day.overtime_hours}::numeric, ${day.budget_category_id}::uuid,
      daily_wage_cents, case when pays_overtime then coalesce(overtime_rate_cents, 0) else 0 end
    from employees where id = ${employeeId} returning id`);
  return rows[0]!.id;
}

/** The wage of that day does not change. The overtime rate is only taken now if that day had none. */
export async function changeDay(tx: Transaction, id: string, day: DayFields): Promise<void> {
  await tx.execute(sql`
    update attendance set day_fraction = ${day.day_fraction}::numeric, entry_time = ${day.entry_time}::time, exit_time = ${day.exit_time}::time, overtime_hours = ${day.overtime_hours}::numeric, budget_category_id = ${day.budget_category_id}::uuid,
      overtime_rate_cents = case when overtime_rate_cents = 0 then coalesce((select e.overtime_rate_cents from employees e where e.id = employee_id and e.pays_overtime), 0) else overtime_rate_cents end
    where id = ${id}`);
}
