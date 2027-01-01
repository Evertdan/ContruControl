import { sql } from 'drizzle-orm';
import type { EquipmentStatus } from './equipment';
import type { HistoryLine } from './equipment-history';
import type { Transaction } from './tenant';

export type FailureFields = { failure_type: 'mechanical' | 'electrical' | 'hydraulic' | 'other'; severity: 'minor' | 'medium' | 'critical'; description: string; occurred_on: string };
export type Failure = FailureFields & { id: string; equipment_id: string; project_id: string | null; created_by: string; resolution: string | null; meter_value: string | null; cost_cents: number };
export async function findFailure(tx: Transaction, id: string): Promise<Failure | undefined> {
  const { rows } = await tx.execute<Failure>(sql`
    select id, equipment_id, project_id, created_by, failure_type, severity, description, occurred_on::text as occurred_on, resolution, trim_scale(meter_value)::text as meter_value, cost_cents::float8 as cost_cents from equipment_events where id = ${id} and type = 'failure'`);
  return rows[0];
}
type Owner = { organizationId: string; userId: string };
export type Use = { occurred_on: string; hours: string; meter_value: string; budget_category_id: string | null };
export type Fuel = { occurred_on: string; liters: string; cost_cents: number; meter_value: string | null; budget_category_id: string | null };
export type Service = { occurred_on: string; service_type: 'preventive' | 'repair'; description: string; meter_value: string; next_meter: string | null; cost_cents: number };
type SavedEvent = Pick<Use, 'occurred_on' | 'budget_category_id'> & { until_on: string | null; service_type: string | null; next_meter: string | null; description: string | null; id: string; type: string; equipment_id: string; project_id: string | null; created_by: string; hours: string | null; liters: string | null; cost_cents: number; meter_value: string | null; voided_at: Date | null; voided_by: string | null; void_reason: string | null };
export async function findEvent(tx: Transaction, id: string): Promise<SavedEvent | undefined> {
  const { rows } = await tx.execute<SavedEvent>(sql`
    select id, type, equipment_id, project_id, created_by, occurred_on::text as occurred_on, until_on::text as until_on, service_type, trim_scale(next_meter)::text as next_meter, description, trim_scale(hours)::text as hours, trim_scale(liters)::text as liters, cost_cents::float8 as cost_cents, trim_scale(meter_value)::text as meter_value, budget_category_id, voided_at, voided_by, void_reason from equipment_events where id = ${id}`);
  return rows[0];
}
/** Saves some hours of work with what they cost to the project. False when the id is taken. */
export async function addUse(tx: Transaction, { organizationId, userId }: Owner, one: Use & { id: string; equipment_id: string; project_id: string | null }, cents: bigint): Promise<boolean> {
  const { rowCount } = await tx.execute(sql`
    insert into equipment_events (id, organization_id, created_by, equipment_id, project_id, budget_category_id, type, occurred_on, meter_value, hours, cost_cents)
    values (${one.id}, ${organizationId}, ${userId}, ${one.equipment_id}, ${one.project_id}, ${one.budget_category_id}, 'usage', ${one.occurred_on}, ${one.meter_value}, ${one.hours}, ${cents}) on conflict (id) do nothing`);
  if (rowCount !== 1) return false;
  if (one.project_id && cents > 0n) await tx.execute(sql`
    insert into cost_entries (id, organization_id, created_by, project_id, budget_category_id, category, occurred_on, amount_cents, source_type, source_id)
    values (gen_random_uuid(), ${organizationId}, ${userId}, ${one.project_id}, ${one.budget_category_id}, 'tools', ${one.occurred_on}, ${cents}, 'equipment_event', ${one.id})`);
  return true;
}
/** Saves a load of fuel. Its cost gets to the project through its expense. False when the id is taken. */
export async function addFuel(tx: Transaction, { organizationId, userId }: Owner, one: Fuel & { id: string; equipment_id: string; project_id: string | null }): Promise<boolean> {
  const { rowCount } = await tx.execute(sql`
    insert into equipment_events (id, organization_id, created_by, equipment_id, project_id, budget_category_id, type, occurred_on, meter_value, liters, cost_cents)
    values (${one.id}, ${organizationId}, ${userId}, ${one.equipment_id}, ${one.project_id}, ${one.budget_category_id}, 'fuel', ${one.occurred_on}, ${one.meter_value}, ${one.liters}, ${one.cost_cents}) on conflict (id) do nothing`);
  return rowCount === 1;
}
/** Saves a service, and counts the next one from what its meter shows. False when the id is taken. */
export async function addService(tx: Transaction, { organizationId, userId }: Owner, one: Service & { id: string; equipment_id: string; project_id: string | null }, interval: string): Promise<boolean> {
  const { rowCount } = await tx.execute(sql`
    insert into equipment_events (id, organization_id, created_by, equipment_id, project_id, type, service_type, occurred_on, meter_value, next_meter, description, cost_cents)
    values (${one.id}, ${organizationId}, ${userId}, ${one.equipment_id}, ${one.project_id}, 'maintenance', ${one.service_type}, ${one.occurred_on}, ${one.meter_value}, ${one.next_meter}, ${one.description}, ${one.cost_cents}) on conflict (id) do nothing`);
  if (rowCount === 1) await tx.execute(sql`update equipment set meter_value = ${one.meter_value}, last_maintenance_meter = ${one.meter_value}, maintenance_interval = ${interval} where id = ${one.equipment_id}`);
  return rowCount === 1;
}
export type EventExpense = { id: string; folio: string; status: string };
/** The expense that an event left, to upload its invoice there. */
export async function expenseOf(tx: Transaction, eventId: string): Promise<EventExpense | null> {
  const { rows } = await tx.execute<EventExpense>(sql`select id, folio, status from transactions where source_type = 'equipment_event' and source_id = ${eventId}`);
  return rows[0] ?? null;
}
/** What was said last counts from its day on: it takes the place of any later move that was already written. */
const isSuperseded = sql`exists (select 1 from equipment_events n where n.equipment_id = e.equipment_id and n.type = 'assignment' and n.occurred_on < e.occurred_on and n.created_at > e.created_at)`;
/** The moves of a machine that no longer count. */
export async function supersededMoves(tx: Transaction, equipmentId: string): Promise<Set<string>> {
  const { rows } = await tx.execute<{ id: string }>(sql`select id from equipment_events e where equipment_id = ${equipmentId} and type = 'assignment' and ${isSuperseded}`);
  return new Set(rows.map(({ id }) => id));
}
/** The projects where a machine was on a day, the last one first: two when it moved that day. Before its history, where it began. */
export async function placesOn(tx: Transaction, equipmentId: string, day: string): Promise<(string | null)[]> {
  const history = sql`from equipment_events e where equipment_id = ${equipmentId} and type = 'assignment' and not ${isSuperseded}`;
  const { rows } = await tx.execute<{ project_id: string | null }>(sql`
    select project_id ${history} and (occurred_on = ${day} or id = coalesce(
      (select id ${history} and occurred_on < ${day} order by occurred_on desc, created_at desc, id limit 1), (select id ${history} order by occurred_on, created_at, id limit 1)))
    order by occurred_on desc, created_at desc, id`);
  return rows.map(({ project_id }) => project_id);
}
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
export const setStatus = async (tx: Transaction, id: string, status: EquipmentStatus): Promise<void> => void (await tx.execute(sql`update equipment set status = ${status} where id = ${id}`));
export const setMeter = async (tx: Transaction, id: string, value: string): Promise<void> => void (await tx.execute(sql`update equipment set meter_value = ${value} where id = ${id}`));

export type RepairExpense = { payment_method: string | null; has_invoice: boolean; occurred_on: string; project_id: string | null; budget_category_id: string | null };
/** The expense as the repair registered it, without what somebody corrected later. */
export async function findRepairExpense(tx: Transaction, eventId: string): Promise<RepairExpense | undefined> {
  const { rows } = await tx.execute<RepairExpense>(sql`
    select payment_method, has_invoice, occurred_on::text as occurred_on, project_id, budget_category_id from transactions where source_type = 'equipment_event' and source_id = ${eventId} order by created_at limit 1`);
  return rows[0];
}

/** Whether its expense was registered with this payment. */
export async function isSamePayment(tx: Transaction, eventId: string, { payment_method, has_invoice, budget_category_id }: { payment_method: string | undefined; has_invoice: boolean; budget_category_id: string | null }): Promise<boolean> {
  const saved = await findRepairExpense(tx, eventId);
  return !saved || (saved.payment_method === payment_method && saved.has_invoice === has_invoice && saved.budget_category_id === budget_category_id);
}

/** What read the meter after a use, another use first. Every use ends above all the readings before it, so whatever is not below came later. */
export async function laterReading(tx: Transaction, { id, equipment_id, meter_value }: Pick<SavedEvent, 'id' | 'equipment_id' | 'meter_value'>): Promise<HistoryLine['type'] | undefined> {
  const { rows } = await tx.execute<Pick<HistoryLine, 'type'>>(sql`
    select type from equipment_events where equipment_id = ${equipment_id} and id <> ${id} and voided_at is null and meter_value >= ${meter_value}::numeric order by type = 'usage' desc, created_at desc limit 1`);
  return rows[0]?.type;
}
/** The use stays with its reason, a reversal compensates what it charged, and the meter shows its last reading that counts: of an event, or the one it came with. */
export async function saveUseVoid(tx: Transaction, { organizationId, userId }: Owner, { id, equipment_id }: Pick<SavedEvent, 'id' | 'equipment_id'>, reason: string): Promise<void> {
  await tx.execute(sql`update equipment_events set voided_at = now(), voided_by = ${userId}, void_reason = ${reason} where id = ${id}`);
  await tx.execute(sql`
    insert into cost_entries (id, organization_id, created_by, project_id, budget_category_id, category, occurred_on, amount_cents, source_type, source_id)
    select gen_random_uuid(), ${organizationId}, ${userId}, project_id, budget_category_id, category, occurred_on, -amount_cents, 'reversal', source_id from cost_entries where source_type = 'equipment_event' and source_id = ${id}`);
  await tx.execute(sql`
    update equipment set meter_value = greatest(last_maintenance_meter, (select max(e.meter_value) from equipment_events e where e.equipment_id = equipment.id and e.voided_at is null)) where id = ${equipment_id}`);
}
