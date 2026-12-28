import { sql } from 'drizzle-orm';
import type { Page } from '@/lib/server/page';
import { plain } from './clients';
import type { Kind, Saved } from './records';
import type { Transaction } from './tenant';

export type EquipmentStatus = 'active' | 'failure' | 'maintenance' | 'inactive' | 'in_transit';
export type EquipmentFields = {
  name: string; kind: 'machinery' | 'vehicle'; ownership: 'owned' | 'rented'; monthly_cost_cents: number; monthly_hours: string; maintenance_interval: string;
  fuel_liters_per_hour: string; fuel_price_cents: number; operator_employee_id: string | null;
};
/** What is said when it is registered. Later only its uses and its assignments change it. */
export type FirstFields = { meter_unit: 'hours' | 'km'; meter_value: string; last_maintenance_meter: string; project_id: string | null };
export type Equipment = Saved<EquipmentFields & FirstFields> & { status: EquipmentStatus };

export const equipment: Kind<EquipmentFields> = {
  table: 'equipment',
  entityType: 'equipment',
  action: 'equipment.write',
  fields: ['name', 'kind', 'ownership', 'monthly_cost_cents', 'monthly_hours', 'maintenance_interval', 'fuel_liters_per_hour', 'fuel_price_cents', 'operator_employee_id'],
  columns: sql.raw(`id, name, kind, ownership, monthly_cost_cents::float8 as monthly_cost_cents, trim_scale(monthly_hours)::text as monthly_hours, trim_scale(maintenance_interval)::text as maintenance_interval,
    trim_scale(fuel_liters_per_hour)::text as fuel_liters_per_hour, fuel_price_cents::float8 as fuel_price_cents, operator_employee_id, meter_unit, trim_scale(meter_value)::text as meter_value,
    trim_scale(last_maintenance_meter)::text as last_maintenance_meter, project_id, status, version, archived_at`),
  messages: { missing: 'No encontramos este equipo.', duplicate: 'Ese equipo ya existe con otros datos.', changed: 'Alguien cambió este equipo. Revisa los datos actuales.' },
};
export const newEquipment: Kind<EquipmentFields & FirstFields> = { ...equipment, fields: [...equipment.fields, 'meter_unit', 'meter_value', 'last_maintenance_meter', 'project_id'] };

export type OpenFailure = { id: string; failure_type: string; severity: 'minor' | 'medium' | 'critical'; description: string; reported_at: string; reported_by: string | null };
export type EquipmentFilter = { projectIds?: string[] | undefined; id?: string; ids?: string[]; project_id?: string | undefined; status?: EquipmentStatus | undefined; archived: boolean; q: string };
export type ListedEquipment = Equipment & { project: string | null; operator: string | null; next_maintenance_meter: string; /** The open ones, the most serious first. */ failures: OpenFailure[]; /** What the operator earns in a day of so many hours. */ wage_cents: number; work_hours: string };
const reached = ({ projectIds, project_id }: Pick<EquipmentFilter, 'projectIds' | 'project_id'>) => sql`${projectIds ? sql`and e.project_id = any(${sql.param(projectIds)}::uuid[])` : sql``} ${project_id ? sql`and e.project_id = ${project_id}` : sql``}`;

export async function listEquipment(tx: Transaction, { after, limit }: Page, { id, ids, status, archived, q, ...places }: EquipmentFilter): Promise<ListedEquipment[]> {
  const { rows } = await tx.execute<ListedEquipment>(sql`
    select e.*, p.name as project, w.name as operator, trim_scale(e.last_maintenance_meter::numeric + e.maintenance_interval::numeric)::text as next_maintenance_meter,
      (select coalesce(json_agg(json_build_object('id', f.id, 'failure_type', f.failure_type, 'severity', f.severity, 'description', f.description, 'reported_at', to_char(f.created_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'reported_by', (select name from team_members t where t.user_id = f.created_by limit 1)) order by array_position(array['critical', 'medium', 'minor'], f.severity), f.created_at, f.id), '[]')
        from equipment_events f where f.equipment_id = e.id and f.type = 'failure' and f.resolved_at is null) as failures,
      coalesce(w.daily_wage_cents, 0)::float8 as wage_cents, trim_scale(coalesce(w.work_hours, 8))::text as work_hours
    from (select ${equipment.columns} from equipment) e left join projects p on p.id = e.project_id left join employees w on w.id = e.operator_employee_id
    where ${id ? sql`e.id = ${id}` : ids ? sql`e.id = any(${sql.param(ids)}::uuid[])` : sql`(e.archived_at is not null) = ${archived}`} ${reached(places)} ${status ? sql`and e.status = ${status}` : sql``}
      ${q ? sql`and position(${plain(sql`${q}::text`)} in ${plain(sql`e.name`)}) > 0` : sql``} ${after ? sql`and (lower(e.name), e.id) > (lower(${after[0]}), ${after[1]}::uuid)` : sql``}
    order by lower(e.name), e.id limit ${limit + 1}`);
  return rows;
}

export type Fleet = Record<EquipmentStatus, number>;
export async function countFleet(tx: Transaction, places: Pick<EquipmentFilter, 'projectIds' | 'project_id'>): Promise<Fleet> {
  const { rows } = await tx.execute<{ status: EquipmentStatus; count: number }>(sql`select e.status, count(*)::int as count from equipment e where e.archived_at is null ${reached(places)} group by e.status`);
  return { active: 0, failure: 0, maintenance: 0, inactive: 0, in_transit: 0, ...Object.fromEntries(rows.map(({ status, count }) => [status, count])) };
}

/** A line of its history: where it began, or where it went. False when the id is taken. */
export async function addAssignment(tx: Transaction, { organizationId, userId }: { organizationId: string; userId: string }, one: { id?: string; equipment_id: string; project_id: string | null; day: string; until?: string | null; meter_value: string }): Promise<boolean> {
  const { rowCount } = await tx.execute(sql`
    insert into equipment_events (id, organization_id, created_by, equipment_id, project_id, type, occurred_on, until_on, meter_value)
    values (${one.id ?? crypto.randomUUID()}, ${organizationId}, ${userId}, ${one.equipment_id}, ${one.project_id}, 'assignment', ${one.day}, ${one.until ?? null}, ${one.meter_value}) on conflict (id) do nothing`);
  return rowCount === 1;
}

export async function equipmentAfter(tx: Transaction, after: string, limit: number, projectIds?: string[]): Promise<string[]> {
  const { rows } = await tx.execute<{ id: string }>(sql`select e.id from equipment e where e.id > ${after}::uuid and e.archived_at is null ${reached({ projectIds })} order by e.id limit ${limit}`);
  return rows.map(({ id }) => id);
}
export async function equipmentOfProjects(tx: Transaction, projectIds: string[]): Promise<string[]> {
  const { rows } = await tx.execute<{ id: string }>(sql`select e.id from equipment e where e.archived_at is null ${reached({ projectIds })}`);
  return rows.map(({ id }) => id);
}
export const placeAt = async (tx: Transaction, id: string, projectId: string | null): Promise<void> => void (await tx.execute(sql`update equipment set project_id = ${projectId} where id = ${id}`));
