import { sql } from 'drizzle-orm';
import type { Page } from '@/lib/server/page';
import { plain } from './clients';
import type { Kind, Saved } from './records';
import type { Transaction } from './tenant';

type WorkerKind = 'site' | 'office';
type WorkerStatus = 'active' | 'resting' | 'sick' | 'injured' | 'terminated';
export type EmployeeFields = {
  name: string; kind: WorkerKind; category: string; daily_wage_cents: number; work_hours: string; lunch_hours: string; pays_overtime: boolean; overtime_rate_cents: number | null; phone: string | null;
};
export type Employee = Omit<Saved<EmployeeFields>, 'archived_at'> & { status: WorkerStatus; terminated_on: string | null };

const columns = `employees.id, employees.name, kind, category, daily_wage_cents::float8 as daily_wage_cents, trim_scale(work_hours)::text as work_hours, trim_scale(lunch_hours)::text as lunch_hours,
  pays_overtime, overtime_rate_cents::float8 as overtime_rate_cents, phone, employees.status, terminated_on::text as terminated_on, employees.version`;
export const employees: Kind<EmployeeFields> = {
  table: 'employees',
  entityType: 'employee',
  action: 'worker.write',
  fields: ['name', 'kind', 'category', 'daily_wage_cents', 'work_hours', 'lunch_hours', 'pays_overtime', 'overtime_rate_cents', 'phone'],
  columns: sql.raw(columns),
  messages: { missing: 'No encontramos a este trabajador.', duplicate: 'Ese trabajador ya existe con otros datos.', changed: 'Alguien cambió a este trabajador. Revisa los datos actuales.' },
};

export async function setEmployeeStatus(tx: Transaction, id: string, status: WorkerStatus, lastDay: string | null): Promise<void> {
  await tx.execute(sql`update employees set status = ${status}, terminated_on = ${lastDay} where id = ${id}`);
}

/** The latest day with a list for this worker, even an absence. */
export async function lastAttendance(tx: Transaction, id: string): Promise<string | null> {
  const { rows } = await tx.execute<{ day: string | null }>(sql`select max(work_date)::text as day from attendance where employee_id = ${id}`);
  return rows[0]!.day;
}

type Owner = { organizationId: string; userId: string; projectId: string };
/** Each stay in a project is a row, so whoever comes back owes no list for the days in between, and still owes the ones before. */
export async function assignEmployees(tx: Transaction, { organizationId, userId, projectId }: Owner, ids: string[]): Promise<void> {
  await tx.execute(sql`
    insert into employee_projects (id, organization_id, created_by, employee_id, project_id)
    select gen_random_uuid(), ${organizationId}, ${userId}, id, ${projectId} from unnest(${sql.param(ids)}::uuid[]) as id
    on conflict (employee_id, project_id) where removed_at is null do nothing`);
}
export async function removeEmployees(tx: Transaction, projectId: string, ids: string[]): Promise<void> {
  await tx.execute(sql`update employee_projects set removed_at = now() where project_id = ${projectId} and employee_id = any(${sql.param(ids)}::uuid[]) and removed_at is null`);
}

/** Whoever leaves the company also leaves its projects, at the end of the last day. Correcting that day moves the same stays. */
export async function endStays(tx: Transaction, employeeId: string, lastDay: string, before: string | null): Promise<void> {
  const endOf = (day: string | null) => sql`((${day}::date + 1)::timestamp at time zone (select timezone from organizations where id = organization_id)) - interval '1 second'`;
  await tx.execute(sql`update employee_projects set removed_at = ${endOf(lastDay)} where employee_id = ${employeeId} and (removed_at is null or removed_at > ${endOf(lastDay)} or removed_at = ${endOf(before)})`);
}

export type Crew = Pick<Employee, 'id' | 'name' | 'kind' | 'category' | 'status' | 'daily_wage_cents'> & { assigned: boolean; days: number; paid_cents: number };
/** The people of a project with the days that they worked there and what their paid receipts charged to it, and who else could be. */
export async function listCrew(tx: Transaction, projectId: string): Promise<Crew[]> {
  const { rows } = await tx.execute<Crew>(sql`
    select e.id, e.name, e.kind, e.category, e.status, e.daily_wage_cents::float8 as daily_wage_cents, a.id is not null as assigned,
      (select coalesce(sum(day_fraction), 0) from attendance where employee_id = e.id and project_id = ${projectId})::float8 as days, coalesce(paid.cents, 0)::float8 as paid_cents
    from employees e left join employee_projects a on a.employee_id = e.id and a.project_id = ${projectId} and a.removed_at is null
    -- What closing charged to the project is gross: the advances that it discounted were money already received.
    left join (select i.employee_id, sum(c.amount_cents) as cents from cost_entries c join payroll_items i on i.id = c.source_id
      where c.project_id = ${projectId} and c.source_type = 'payroll_item' and i.paid_at is not null group by i.employee_id) paid on paid.employee_id = e.id
    where e.status <> 'terminated' order by lower(e.name), e.id`);
  return rows;
}

/** `projectIds` are the projects that this person can see; `assignedOnly` leaves out who is in none of them. */
export type EmployeeReach = { projectIds?: string[]; assignedOnly: boolean };
export type EmployeeFilter = { q: string; state: 'active' | 'inactive'; kind?: WorkerKind; project_id?: string };
export type ListedEmployee = Employee & { projects: { id: string; name: string }[] };

const projectsOf = ({ projectIds }: EmployeeReach) => sql`(
  select coalesce(json_agg(json_build_object('id', p.id, 'name', p.name) order by p.name, p.id), '[]') from employee_projects a join projects p on p.id = a.project_id
  where a.employee_id = employees.id and a.removed_at is null ${projectIds ? sql`and p.id = any(${sql.param(projectIds)}::uuid[])` : sql``})`;
export const isReached = ({ projectIds, assignedOnly }: EmployeeReach) =>
  assignedOnly ? sql`exists (select 1 from employee_projects a where a.employee_id = employees.id and a.removed_at is null and a.project_id = any(${sql.param(projectIds ?? [])}::uuid[]))` : sql`true`;

export async function findEmployee(tx: Transaction, id: string, reach: EmployeeReach): Promise<ListedEmployee | undefined> {
  const { rows } = await tx.execute<ListedEmployee>(sql`select ${employees.columns}, ${projectsOf(reach)} as projects from employees where id = ${id} and ${isReached(reach)}`);
  return rows[0];
}

export async function listEmployees(tx: Transaction, { after, limit }: Page, { q, state, kind, project_id }: EmployeeFilter, reach: EmployeeReach): Promise<(ListedEmployee & { place: string })[]> {
  const { rows } = await tx.execute<ListedEmployee & { place: string }>(sql`
    select ${employees.columns}, ${projectsOf(reach)} as projects, lower(employees.name) as place from employees
    where (status = 'terminated') = ${state === 'inactive'} and ${isReached(reach)}
      ${kind ? sql`and kind = ${kind}` : sql``}
      ${q ? sql`and (position(${plain(sql`${q}::text`)} in ${plain(sql`employees.name`)}) > 0 or position(${plain(sql`${q}::text`)} in ${plain(sql`category`)}) > 0)` : sql``}
      ${project_id ? sql`and exists (select 1 from employee_projects a where a.employee_id = employees.id and a.removed_at is null and a.project_id = ${project_id} ${reach.projectIds ? sql`and a.project_id = any(${sql.param(reach.projectIds)}::uuid[])` : sql``})` : sql``}
      ${after ? sql`and (lower(employees.name), employees.id) > (${after[0]}, ${after[1]}::uuid)` : sql``}
    order by lower(employees.name), employees.id limit ${limit + 1}`);
  return rows;
}

/** How many this person can see in each tab, and the categories that the company uses. */
export async function countEmployees(tx: Transaction, reach: EmployeeReach) {
  const { rows } = await tx.execute<{ active: number; inactive: number; categories: Record<WorkerKind, string[]> }>(sql`
    select (count(*) filter (where status <> 'terminated'))::int as active, (count(*) filter (where status = 'terminated'))::int as inactive,
      json_build_object('site', coalesce(json_agg(distinct category) filter (where kind = 'site'), '[]'), 'office', coalesce(json_agg(distinct category) filter (where kind = 'office'), '[]')) as categories
    from employees where ${isReached(reach)}`);
  return rows[0]!;
}
