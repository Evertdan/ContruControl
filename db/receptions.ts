import { sql } from 'drizzle-orm';
import type { Transaction } from './tenant';

type Owner = { organizationId: string; userId: string };
export type ReceivedItem = { id: string; order_item_id: string; ok_quantity: string; missing_quantity: string; damaged_quantity: string; reason: string | null };
export type ReceptionFile = { id: string; name: string; type: string; status: 'pending' | 'ready' | 'failed' };
export type Reception = { id: string; order_id: string; received_at: string; received_by: string; receiver: string | null; created_by: string; needs_review: boolean; notes: string | null; items: (ReceivedItem & { product_name: string; unit: string })[]; files: ReceptionFile[] };

const receptions = sql`
  select r.id, r.order_id, to_char(r.received_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as received_at, r.received_by, (select name from team_members m where m.user_id = r.received_by limit 1) as receiver, r.created_by, r.needs_review, r.notes,
    (select json_agg(json_build_object('id', i.id, 'order_item_id', i.order_item_id, 'product_name', o.product_name, 'unit', o.unit, 'ok_quantity', trim_scale(i.ok_quantity)::text, 'missing_quantity', trim_scale(i.missing_quantity)::text,
      'damaged_quantity', trim_scale(i.damaged_quantity)::text, 'reason', i.reason) order by o.position, o.id) from reception_items i join purchase_order_items o on o.id = i.order_item_id where i.reception_id = r.id) as items,
    (select coalesce(json_agg(json_build_object('id', f.id, 'name', f.original_name, 'type', f.mime_type, 'status', f.status) order by f.created_at, f.id), '[]') from file_links l join files f on f.id = l.file_id where l.entity_type = 'reception' and l.entity_id = r.id) as files
  from receptions r`;

/** What arrived of an order, the latest first. */
export async function receptionsOf(tx: Transaction, orderId: string): Promise<Reception[]> {
  return (await tx.execute<Reception>(sql`${receptions} where r.order_id = ${orderId} order by r.received_at desc, r.id`)).rows;
}

export async function findReception(tx: Transaction, id: string): Promise<Reception | undefined> {
  return (await tx.execute<Reception>(sql`${receptions} where r.id = ${id}`)).rows[0];
}

/** Whether this person belongs to the team, now or before. */
export async function isOfTeam(tx: Transaction, userId: string): Promise<boolean> {
  return (await tx.execute(sql`select 1 from team_members where user_id = ${userId} limit 1`)).rows.length > 0;
}

/** Says whether it is new: an id may already be of another order. */
export async function insertReception(tx: Transaction, { organizationId, userId }: Owner, { items, ...one }: Pick<Reception, 'id' | 'order_id' | 'received_at' | 'received_by' | 'needs_review' | 'notes'> & { items: (ReceivedItem & { total_cents: number })[] }): Promise<boolean> {
  const { rowCount } = await tx.execute(sql`
    insert into receptions (id, organization_id, created_by, order_id, received_at, received_by, needs_review, notes)
    values (${one.id}, ${organizationId}, ${userId}, ${one.order_id}, ${one.received_at}, ${one.received_by}, ${one.needs_review}, ${one.notes}) on conflict (id) do nothing`);
  if (rowCount !== 1) return false;
  await tx.execute(sql`
    insert into reception_items (id, organization_id, created_by, reception_id, order_item_id, ok_quantity, missing_quantity, damaged_quantity, reason, total_cents)
    select i.id, ${organizationId}, ${userId}, ${one.id}, i.order_item_id, i.ok_quantity, i.missing_quantity, i.damaged_quantity, i.reason, i.total_cents
    from jsonb_to_recordset(${JSON.stringify(items)}::jsonb) as i(id uuid, order_item_id uuid, ok_quantity numeric, missing_quantity numeric, damaged_quantity numeric, reason text, total_cents bigint)`);
  return true;
}

/** Only what arrived in good condition counts as received and goes into the stock, at the price of the order. */
export async function stockReception(tx: Transaction, { organizationId, userId }: Owner, id: string): Promise<void> {
  // Always in the same order: two orders with the same materials may arrive at once.
  await tx.execute(sql`select 1 from materials where id in (select p.material_id from reception_items i join purchase_order_items o on o.id = i.order_item_id join products p on p.id = o.product_id where i.reception_id = ${id}) order by id for update`);
  await tx.execute(sql`update purchase_order_items o set received_quantity = o.received_quantity + i.ok_quantity from reception_items i where i.reception_id = ${id} and i.order_item_id = o.id and i.ok_quantity > 0`);
  const received = sql`
    reception_items i join receptions r on r.id = i.reception_id join purchase_order_items o on o.id = i.order_item_id join purchase_orders d on d.id = r.order_id
    join products p on p.id = o.product_id join organizations c on c.id = r.organization_id where r.id = ${id} and i.ok_quantity > 0 and p.material_id is not null`;
  await tx.execute(sql`
    insert into stock_movements (id, organization_id, created_by, material_id, type, to_location_id, quantity, unit_cost_cents, occurred_on, reception_item_id)
    select gen_random_uuid(), ${organizationId}, ${userId}, p.material_id, 'reception', d.location_id, i.ok_quantity, o.unit_price_cents, (r.received_at at time zone c.timezone)::date, i.id from ${received}`);
  // The phones keep the stock with the material, and the change is logged in the order.
  await tx.execute(sql`insert into change_log (organization_id, entity_type, entity_id, operation) select distinct ${organizationId}::uuid, 'material', p.material_id, 'upsert' from ${received}`);
  // One that arrives late from a phone does not replace a newer cost.
  await tx.execute(sql`
    update materials m set last_cost_cents = n.cents from (select distinct on (p.material_id) p.material_id, o.unit_price_cents as cents, r.received_at from ${received} order by p.material_id, o.position desc, o.id) n
    where m.id = n.material_id and not exists (select 1 from stock_movements s join reception_items x on x.id = s.reception_item_id join receptions y on y.id = x.reception_id where s.material_id = m.id and y.received_at > n.received_at)`);
}

/** The materials of an order that go to no stock, because the product of the supplier is of no material of the company. */
export async function unstocked(tx: Transaction, receptionId: string): Promise<string[]> {
  const { rows } = await tx.execute<{ name: string }>(sql`
    select o.product_name as name from reception_items i join purchase_order_items o on o.id = i.order_item_id join products p on p.id = o.product_id
    where i.reception_id = ${receptionId} and i.ok_quantity > 0 and not exists (select 1 from stock_movements where reception_item_id = i.id) order by o.position, o.id`);
  return rows.map(({ name }) => name);
}

export async function saveOrderStatus(tx: Transaction, id: string, status: 'partial' | 'received' | 'closed', reason: string | null = null): Promise<void> {
  await tx.execute(sql`update purchase_orders set status = ${status}, status_reason = ${reason} where id = ${id}`);
}

/** What is already owed for each line of an order, without VAT. */
export async function chargedOf(tx: Transaction, orderId: string): Promise<Map<string, bigint>> {
  const { rows } = await tx.execute<{ id: string; total: string }>(sql`select i.order_item_id as id, sum(i.total_cents)::text as total from reception_items i join receptions r on r.id = i.reception_id where r.order_id = ${orderId} group by i.order_item_id`);
  return new Map(rows.map(({ id, total }) => [id, BigInt(total)]));
}

/** The VAT of what was received so far, without the one that other receptions of the order already have. */
export async function taxOwed(tx: Transaction, orderId: string): Promise<bigint> {
  const { rows } = await tx.execute<{ total: string }>(sql`select coalesce(sum(p.tax_cents), 0)::text as total from payables p join receptions r on r.id = p.reception_id where r.order_id = ${orderId}`);
  return BigInt(rows[0]!.total);
}

/** A reception creates one debt with the supplier, and its cost goes once to the budget line of each material. Paying it later adds no cost. */
export async function chargeReception(tx: Transaction, { organizationId, userId }: Owner, id: string, { subtotal, tax }: { subtotal: bigint; tax: bigint }): Promise<void> {
  if (subtotal + tax === 0n) return;
  await tx.execute(sql`
    insert into payables (id, organization_id, created_by, supplier_id, reception_id, project_id, due_date, subtotal_cents, tax_cents, total_cents)
    select gen_random_uuid(), ${organizationId}, ${userId}, d.supplier_id, r.id, d.project_id, (r.received_at at time zone c.timezone)::date + s.credit_days, ${subtotal}, ${tax}, ${subtotal + tax}
    from receptions r join purchase_orders d on d.id = r.order_id join suppliers s on s.id = d.supplier_id join organizations c on c.id = r.organization_id where r.id = ${id}`);
  await tx.execute(sql`
    insert into cost_entries (id, organization_id, created_by, project_id, budget_category_id, category, occurred_on, amount_cents, source_type, source_id)
    select gen_random_uuid(), ${organizationId}, ${userId}, d.project_id, o.budget_category_id, 'materials', (r.received_at at time zone c.timezone)::date, i.total_cents, 'reception_item', i.id
    from reception_items i join receptions r on r.id = i.reception_id join purchase_order_items o on o.id = i.order_item_id join purchase_orders d on d.id = r.order_id join organizations c on c.id = r.organization_id
    where r.id = ${id} and d.project_id is not null and i.total_cents > 0`);
}
