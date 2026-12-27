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

/** `projectIds` are the projects that this person can see; `assignedOnly` leaves out who is in none of them. */
export type EmployeeReach = { projectIds?: string[]; assignedOnly: boolean };
export type EmployeeFilter = { q: string; state: 'active' | 'inactive'; kind?: WorkerKind; project_id?: string };
export type ListedEmployee = Employee & { projects: { id: string; name: string }[] };

const projectsOf = ({ projectIds }: EmployeeReach) => sql`(
  select coalesce(json_agg(json_build_object('id', p.id, 'name', p.name) order by p.name, p.id), '[]') from employee_projects a join projects p on p.id = a.project_id
  where a.employee_id = employees.id and a.removed_at is null ${projectIds ? sql`and p.id = any(${sql.param(projectIds)}::uuid[])` : sql``})`;
const isReached = ({ projectIds, assignedOnly }: EmployeeReach) =>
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
