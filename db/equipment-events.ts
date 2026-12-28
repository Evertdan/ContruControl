import { sql } from 'drizzle-orm';
import type { Transaction } from './tenant';

export type FailureFields = { failure_type: 'mechanical' | 'electrical' | 'hydraulic' | 'other'; severity: 'minor' | 'medium' | 'critical'; description: string; occurred_on: string };
export type Failure = FailureFields & { id: string; equipment_id: string; project_id: string | null; created_by: string; resolution: string | null; meter_value: string | null; cost_cents: number };
export async function findFailure(tx: Transaction, id: string): Promise<Failure | undefined> {
  const { rows } = await tx.execute<Failure>(sql`
    select id, equipment_id, project_id, created_by, failure_type, severity, description, occurred_on::text as occurred_on, resolution, trim_scale(meter_value)::text as meter_value, cost_cents::float8 as cost_cents from equipment_events where id = ${id} and type = 'failure'`);
  return rows[0];
}
type Owner = { organizationId: string; userId: string };
/** False when the id is taken. */
export async function addFailure(tx: Transaction, { organizationId, userId }: Owner, one: FailureFields & { id: string; equipment_id: string; project_id: string | null }): Promise<boolean> {
  const { rowCount } = await tx.execute(sql`
    insert into equipment_events (id, organization_id, created_by, equipment_id, project_id, type, occurred_on, failure_type, severity, description)
    values (${one.id}, ${organizationId}, ${userId}, ${one.equipment_id}, ${one.project_id}, 'failure', ${one.occurred_on}, ${one.failure_type}, ${one.severity}, ${one.description}) on conflict (id) do nothing`);
  return rowCount === 1;
}
export async function endFailure(tx: Transaction, id: string, { resolution, cost_cents, meter_value }: { resolution: string; cost_cents: number; meter_value: string | null }): Promise<void> {
  await tx.execute(sql`update equipment_events set resolved_at = now(), resolution = ${resolution}, cost_cents = ${cost_cents}, meter_value = ${meter_value} where id = ${id}`);
}
export const hasCriticalFailure = async (tx: Transaction, equipmentId: string): Promise<boolean> =>
  (await tx.execute(sql`select 1 from equipment_events where equipment_id = ${equipmentId} and type = 'failure' and severity = 'critical' and resolved_at is null limit 1`)).rowCount === 1;
export const setStatus = async (tx: Transaction, id: string, status: 'active' | 'failure'): Promise<void> => void (await tx.execute(sql`update equipment set status = ${status} where id = ${id}`));
export const setMeter = async (tx: Transaction, id: string, value: string): Promise<void> => void (await tx.execute(sql`update equipment set meter_value = ${value} where id = ${id}`));

export type RepairExpense = { payment_method: string | null; has_invoice: boolean; occurred_on: string; project_id: string | null; budget_category_id: string | null };
/** The expense as the repair registered it, without what somebody corrected later. */
export async function findRepairExpense(tx: Transaction, eventId: string): Promise<RepairExpense | undefined> {
  const { rows } = await tx.execute<RepairExpense>(sql`
    select payment_method, has_invoice, occurred_on::text as occurred_on, project_id, budget_category_id from transactions where source_type = 'equipment_event' and source_id = ${eventId} order by created_at limit 1`);
  return rows[0];
}
