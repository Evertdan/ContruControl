import { sql, type SQL } from 'drizzle-orm';
import { takenBack } from '@/core/shared/material-value';
import { charged, isExempt, isVoided, lineOrder, type OrderStatus } from './orders';
import { cancelPayableAccount, updateOwed } from './payables';
import { changeMaterial, chargesOf, giveBackGone, insertMovement, refreshCosts } from './stock';
import type { Transaction } from './tenant';

type Owner = { organizationId: string; userId: string };
export type ReceivedItem = { id: string; order_item_id: string; ok_quantity: string; missing_quantity: string; damaged_quantity: string; reason: string | null; excess_quantity: string };
export type ExcessDecision = 'duplicate' | 'arrived' | 'returned';
type DecidedExcess = { excess_decision: ExcessDecision | null; excess_decided_by: string | null; excess_decider: string | null; excess_decided_at: string | null };
export type ReceptionFile = { id: string; name: string; type: string; status: 'pending' | 'ready' | 'failed' };
export type Reception = { id: string; order_id: string; received_at: string; received_by: string; receiver: string | null; created_by: string; needs_review: boolean; notes: string | null; voided_at: string | null; voided_by: string | null; voider: string | null; void_reason: string | null; items: (ReceivedItem & DecidedExcess & { product_name: string; unit: string })[]; files: ReceptionFile[] };

const receptions = sql`
  select r.id, r.order_id, to_char(r.received_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as received_at, r.received_by, (select name from team_members m where m.user_id = r.received_by limit 1) as receiver, r.created_by, r.needs_review, r.notes,
    to_char(r.voided_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as voided_at, r.voided_by, (select name from team_members m where m.user_id = r.voided_by limit 1) as voider, r.void_reason,
    (select json_agg(json_build_object('id', i.id, 'order_item_id', i.order_item_id, 'product_name', o.product_name, 'unit', o.unit, 'ok_quantity', trim_scale(i.ok_quantity)::text, 'missing_quantity', trim_scale(i.missing_quantity)::text,
      'damaged_quantity', trim_scale(i.damaged_quantity)::text, 'reason', i.reason, 'excess_quantity', trim_scale(i.excess_quantity)::text, 'excess_decision', i.excess_decision, 'excess_decided_by', i.excess_decided_by,
      'excess_decider', (select name from team_members m where m.user_id = i.excess_decided_by limit 1), 'excess_decided_at', to_char(i.excess_decided_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')) order by o.position, o.id) from reception_items i join purchase_order_items o on o.id = i.order_item_id where i.reception_id = r.id) as items,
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
    insert into reception_items (id, organization_id, created_by, reception_id, order_item_id, ok_quantity, missing_quantity, damaged_quantity, reason, excess_quantity, total_cents)
    select i.id, ${organizationId}, ${userId}, ${one.id}, i.order_item_id, i.ok_quantity, i.missing_quantity, i.damaged_quantity, i.reason, i.excess_quantity, i.total_cents
    from jsonb_to_recordset(${JSON.stringify(items)}::jsonb) as i(id uuid, order_item_id uuid, ok_quantity numeric, missing_quantity numeric, damaged_quantity numeric, reason text, excess_quantity numeric, total_cents bigint)`);
  return true;
}

/** Only what arrived in good condition counts as received and goes into the stock, at the price of the order. Its lines enter one microsecond after another, as they are in the order: what leaves later depends on which one came last. */
export async function stockReception(tx: Transaction, { organizationId, userId }: Owner, id: string): Promise<void> {
  // Always in the same order: two orders with the same materials may arrive at once.
  await tx.execute(sql`select 1 from materials where id in (select p.material_id from reception_items i join purchase_order_items o on o.id = i.order_item_id join products p on p.id = o.product_id where i.reception_id = ${id}) order by id for update`);
  await tx.execute(sql`update purchase_order_items o set received_quantity = o.received_quantity + i.ok_quantity from reception_items i where i.reception_id = ${id} and i.order_item_id = o.id and i.ok_quantity > 0`);
  const received = sql`
    reception_items i join receptions r on r.id = i.reception_id join purchase_order_items o on o.id = i.order_item_id join purchase_orders d on d.id = r.order_id
    join products p on p.id = o.product_id join organizations c on c.id = r.organization_id where r.id = ${id} and i.ok_quantity > 0 and p.material_id is not null`;
  await tx.execute(sql`
    insert into stock_movements (id, organization_id, created_by, material_id, type, to_location_id, quantity, unit_cost_cents, occurred_on, reception_item_id, created_at)
    select gen_random_uuid(), ${organizationId}, ${userId}, p.material_id, 'reception', d.location_id, i.ok_quantity, o.unit_price_cents, (r.received_at at time zone c.timezone)::date, i.id, (select clock_timestamp()) + (row_number() over (order by ${lineOrder('o')}) - 1) * interval '1 microsecond' from ${received}`);
  // The phones keep the stock with the material, and the change is logged in the order.
  await tx.execute(sql`insert into change_log (organization_id, entity_type, entity_id, operation) select distinct ${organizationId}::uuid, 'material', p.material_id, 'upsert' from ${received}`);
  // One that arrives late from a phone does not replace a newer cost.
  await refreshCosts(tx, id, true);
}

/** The materials of an order that go to no stock, because the product of the supplier is of no material of the company. */
export async function unstocked(tx: Transaction, receptionId: string): Promise<string[]> {
  const { rows } = await tx.execute<{ name: string }>(sql`
    select o.product_name as name from reception_items i join purchase_order_items o on o.id = i.order_item_id join products p on p.id = o.product_id
    where i.reception_id = ${receptionId} and i.ok_quantity > 0 and not exists (select 1 from stock_movements where reception_item_id = i.id) order by o.position, o.id`);
  return rows.map(({ name }) => name);
}

export async function saveOrderStatus(tx: Transaction, id: string, status: OrderStatus, reason: string | null = null): Promise<void> {
  await tx.execute(sql`update purchase_orders set status = ${status}, status_reason = ${reason} where id = ${id}`);
}

/** How much of each line is already owed, without VAT. What came over the order is in it once somebody says that it arrived. */
export async function chargedOf(tx: Transaction, orderId: string): Promise<Map<string, { quantity: string; total: bigint }>> {
  const { rows } = await tx.execute<{ id: string; quantity: string; total: string }>(sql`
    select i.id, trim_scale(sum(r.ok_quantity - case when r.excess_decision = 'arrived' then 0 else r.excess_quantity end))::text as quantity, sum(${charged})::bigint::text as total
    from purchase_order_items i join reception_items r on r.order_item_id = i.id where i.order_id = ${orderId} and not ${isVoided(sql`r.reception_id`)} group by i.id`);
  return new Map(rows.map(({ id, quantity, total }) => [id, { quantity, total: BigInt(total) }]));
}

/** What all the accounts of an order already add up to, also with what came over it and is owed. One that was cancelled by hand counts; one of a voided delivery does not. */
export async function owedOf(tx: Transaction, orderId: string): Promise<{ subtotal: bigint; tax: bigint }> {
  const { rows } = await tx.execute<{ subtotal: string; tax: string }>(sql`
    select coalesce(sum(p.subtotal_cents), 0)::text as subtotal, coalesce(sum(p.tax_cents), 0)::text as tax from payables p join receptions r on r.id = p.reception_id where r.order_id = ${orderId} and not ${isVoided(sql`r.id`)}`);
  return { subtotal: BigInt(rows[0]!.subtotal), tax: BigInt(rows[0]!.tax) };
}

/** Each reception has one account. What is added later opens again one that was paid. */
export async function oweReception(tx: Transaction, { organizationId, userId }: Owner, id: string, { subtotal, tax }: { subtotal: bigint; tax: bigint }): Promise<void> {
  if (subtotal + tax === 0n) return;
  const { rows } = await tx.execute<{ id: string }>(sql`
    insert into payables as a (id, organization_id, created_by, supplier_id, reception_id, project_id, due_date, subtotal_cents, tax_cents, total_cents)
    select gen_random_uuid(), ${organizationId}, ${userId}, d.supplier_id, r.id, d.project_id, (r.received_at at time zone c.timezone)::date + s.credit_days, ${subtotal}, ${tax}, ${subtotal + tax}
    from receptions r join purchase_orders d on d.id = r.order_id join suppliers s on s.id = d.supplier_id join organizations c on c.id = r.organization_id where r.id = ${id}
    on conflict (reception_id) do update set subtotal_cents = a.subtotal_cents + excluded.subtotal_cents, tax_cents = a.tax_cents + excluded.tax_cents, total_cents = a.total_cents + excluded.total_cents
    returning id`);
  await updateOwed(tx, rows[0]!.id);
}

/**
 * A reception creates one debt with the supplier, and its cost goes once to the budget line of each material. Paying it later adds no cost.
 * An exempt project does not recover the VAT, so each material takes its part of it. Rounding what is accumulated, the parts always add up to it.
 */
export async function chargeReception(tx: Transaction, { organizationId, userId }: Owner, id: string, money: { subtotal: bigint; tax: bigint }): Promise<void> {
  if (money.subtotal + money.tax === 0n) return;
  await oweReception(tx, { organizationId, userId }, id, money);
  const upTo = sql`sum(l.total_cents) over (order by ${lineOrder('i')})`;
  const taxOf = (accumulated: SQL) => sql`round(${money.tax}::numeric * (${accumulated}) / nullif(sum(l.total_cents) over (), 0))`;
  await tx.execute(sql`
    insert into cost_entries (id, organization_id, created_by, project_id, budget_category_id, category, occurred_on, amount_cents, source_type, source_id)
    select gen_random_uuid(), ${organizationId}, ${userId}, d.project_id, o.budget_category_id, 'materials', (r.received_at at time zone c.timezone)::date, i.total_cents + case when ${isExempt(sql`d.project_id`)} then i.tax else 0 end, 'reception_item', i.id
    from (select l.*, ${taxOf(upTo)} - ${taxOf(sql`${upTo} - l.total_cents`)} as tax from reception_items l join purchase_order_items i on i.id = l.order_item_id where l.reception_id = ${id}) i
      join receptions r on r.id = i.reception_id join purchase_order_items o on o.id = i.order_item_id join purchase_orders d on d.id = r.order_id join organizations c on c.id = r.organization_id
    where r.id = ${id} and d.project_id is not null and i.total_cents > 0`);
  const { rows } = await tx.execute<{ id: string }>(sql`select id from reception_items where reception_id = ${id}`);
  await giveBackGone(tx, { organizationId, userId }, rows.map((one) => one.id));
}

export type Excess = { id: string; reception_id: string; order_item_id: string; product_name: string; unit: string; unit_price_cents: number; quantity: string; ok_quantity: string; decision: ExcessDecision | null; decision_id: string | null; decided_by: string | null; /** Nobody answered: it fitted when another delivery was voided. */ is_automatic: boolean };
// Both are saved at once, so they have the time of the same transaction.
const isAutomatic = sql`(i.excess_decision = 'arrived' and exists (select 1 from receptions x left join reception_items y on y.reception_id = x.id and y.excess_decision = 'duplicate'
  where x.order_id = r.order_id and x.id <> r.id and i.excess_decided_at in (x.voided_at, y.excess_decided_at)))`;
const excesses = sql`
    select i.id, i.reception_id, i.order_item_id, o.product_name, o.unit, o.unit_price_cents::float8 as unit_price_cents, trim_scale(i.excess_quantity)::text as quantity, trim_scale(i.ok_quantity)::text as ok_quantity, i.excess_decision as decision, i.excess_decision_id as decision_id, i.excess_decided_by as decided_by, ${isAutomatic} as is_automatic
    from reception_items i join receptions r on r.id = i.reception_id join purchase_order_items o on o.id = i.order_item_id`;
/** What came over an order in one line of a delivery. The order is already locked. */
export async function findExcess(tx: Transaction, orderId: string, itemId: string): Promise<Excess | undefined> {
  return (await tx.execute<Excess>(sql`${excesses} where r.order_id = ${orderId} and i.id = ${itemId}`)).rows[0];
}

/** What still waits for an answer in the deliveries of an order, the first to arrive first. */
export async function waitingExcesses(tx: Transaction, orderId: string): Promise<Excess[]> {
  return (await tx.execute<Excess>(sql`${excesses} where r.order_id = ${orderId} and i.excess_quantity > 0 and i.excess_decision is null and not ${isVoided(sql`r.id`)} order by r.received_at, r.created_at, r.id, ${lineOrder('o')}`)).rows;
}

/** All the materials that arrived of an order, in the same order as everywhere: another of its deliveries may be charged too. */
export async function lockMaterials(tx: Transaction, orderId: string): Promise<void> {
  await tx.execute(sql`select 1 from materials where id in (select s.material_id from stock_movements s join reception_items i on i.id = s.reception_item_id join receptions r on r.id = i.reception_id where r.order_id = ${orderId}) order by id for update`);
}

/** Every line of a delivery. */
export async function linesOfReception(tx: Transaction, id: string): Promise<Excess[]> {
  return (await tx.execute<Excess>(sql`${excesses} where r.id = ${id} order by ${lineOrder('o')}`)).rows;
}

/** Nothing of it waits for an answer any more. */
export async function saveVoid(tx: Transaction, id: string, { reason, userId }: { reason: string; userId: string }): Promise<void> {
  await tx.execute(sql`update receptions set voided_at = now(), voided_by = ${userId}, void_reason = ${reason}, needs_review = false where id = ${id}`);
}

/** Whether the same line of the order also arrived in another delivery that counts. */
export async function hasOtherDelivery(tx: Transaction, { order_item_id, reception_id }: Excess): Promise<boolean> {
  return (await tx.execute(sql`select 1 from reception_items r where r.order_item_id = ${order_item_id} and r.reception_id <> ${reception_id} and r.ok_quantity > 0 and not ${isVoided(sql`r.reception_id`)} limit 1`)).rows.length > 0;
}

/** Also the id of a line: the costs of both are told apart by it. */
export async function isExcessIdTaken(tx: Transaction, id: string): Promise<boolean> {
  return (await tx.execute(sql`select 1 from reception_items where excess_decision_id = ${id} or id = ${id} limit 1`)).rows.length > 0;
}

/** Before any material, when more than one account of the order can change. */
export async function lockAccounts(tx: Transaction, orderId: string): Promise<void> {
  await tx.execute(sql`select 1 from payables where reception_id in (select id from receptions where order_id = ${orderId}) order by id for update`);
}

/** Locked, so no payment changes it meanwhile. */
export async function accountOfReception(tx: Transaction, receptionId: string): Promise<{ id: string; status: string; paid_cents: number } | undefined> {
  return (await tx.execute<{ id: string; status: string; paid_cents: number }>(sql`select id, status, paid_cents::float8 as paid_cents from payables where reception_id = ${receptionId} for update`)).rows[0];
}

/** The day is the one when it arrived, like the rest of its delivery. The entry is of the decision, because the line may already have its own. An exempt project also takes the VAT. */
export async function chargeExcess(tx: Transaction, { organizationId, userId }: Owner, itemId: string, decisionId: string, { subtotal, tax }: { subtotal: bigint; tax: bigint }): Promise<void> {
  if (subtotal === 0n) return;
  await tx.execute(sql`
    insert into cost_entries (id, organization_id, created_by, project_id, budget_category_id, category, occurred_on, amount_cents, source_type, source_id, created_at)
    select gen_random_uuid(), ${organizationId}, ${userId}, d.project_id, o.budget_category_id, 'materials', (r.received_at at time zone c.timezone)::date, ${subtotal}::bigint + case when ${isExempt(sql`d.project_id`)} then ${tax}::bigint else 0 end, 'reception_item', ${decisionId}, clock_timestamp()
    from reception_items i join receptions r on r.id = i.reception_id join purchase_order_items o on o.id = i.order_item_id join purchase_orders d on d.id = r.order_id join organizations c on c.id = r.organization_id
    where i.id = ${itemId} and d.project_id is not null`);
}

/**
 * Its account is no longer owed, and a reversal compensates each cost that it charged, also of what came over the order. The reversal says which line it was.
 * What the project already got back for that material is not taken again. The project and the materials are locked.
 */
export async function reverseReception(tx: Transaction, { organizationId, userId }: Owner, id: string, accountId?: string): Promise<void> {
  if (accountId) await cancelPayableAccount(tx, accountId);
  const { rows } = await tx.execute<{ id: string; cents: string; project_id: string; material_id: string | null; location_id: string }>(sql`
    select e.id, (e.amount_cents + coalesce(b.amount_cents, 0))::text as cents, e.project_id, s.material_id, s.to_location_id as location_id
    from reception_items i join purchase_order_items o on o.id = i.order_item_id join cost_entries e on e.source_type = 'reception_item' and e.source_id in (i.id, i.excess_decision_id) left join stock_movements s on s.reception_item_id = i.id
      left join cost_entries b on b.source_type = 'reversal' and b.source_id = e.id
    where i.reception_id = ${id} order by ${lineOrder('o')}, e.created_at, e.id`);
  const parts: { id: string; cents: string }[] = rows.filter((one) => !one.material_id);
  for (const material of new Set(rows.flatMap(({ material_id }) => material_id ?? []))) {
    const some = rows.filter(({ material_id }) => material_id === material);
    const taken = takenBack(await chargesOf(tx, material, some[0]!.location_id, some[0]!.project_id), some.map(({ cents }) => BigInt(cents)));
    parts.push(...some.map((one, index) => ({ id: one.id, cents: String(taken[index]) })));
  }
  await tx.execute(sql`
    insert into cost_entries (id, organization_id, created_by, project_id, budget_category_id, category, occurred_on, amount_cents, source_type, source_id, created_at)
    select gen_random_uuid(), ${organizationId}, ${userId}, e.project_id, e.budget_category_id, e.category, e.occurred_on, -p.cents, 'reversal', e.source_id, clock_timestamp()
    from cost_entries e join jsonb_to_recordset(${JSON.stringify(parts)}::jsonb) as p(id uuid, cents bigint) on p.id = e.id where p.cents > 0`);
}

/**
 * Takes it out of the place where it was received, even if it ends below zero: then a movement is missing, and the stock says so.
 * Answers whether it could: the id may already be of another movement.
 */
export async function removeExcess(tx: Transaction, person: Owner, { id: itemId, order_item_id, quantity, unit_price_cents }: Excess, { id, day, reason }: { id: string; day: string; reason: string }): Promise<boolean> {
  await tx.execute(sql`update purchase_order_items set received_quantity = received_quantity - ${quantity}::numeric where id = ${order_item_id}`);
  const { rows: [entry] } = await tx.execute<{ material_id: string; location_id: string }>(sql`
    select s.material_id, s.to_location_id as location_id from stock_movements s join materials m on m.id = s.material_id where s.reception_item_id = ${itemId} for update of m`);
  if (!entry) return true;
  const movement = { id, type: 'adjustment' as const, material_id: entry.material_id, from_location_id: entry.location_id, to_location_id: null, quantity, occurred_on: day, reason, budget_category_id: null, from_budget_category_id: null, counted_quantity: null };
  if (!(await insertMovement(tx, person, movement, unit_price_cents))) return false;
  await changeMaterial(tx, person.organizationId, entry.material_id);
  return true;
}

/** The delivery is still to be reviewed while another of its lines waits. One that was registered twice is decided whole. */
export async function saveExcessDecision(tx: Transaction, { id: itemId, reception_id }: Excess, { id, answer, userId }: { id: string; answer: ExcessDecision; userId: string }): Promise<void> {
  await tx.execute(sql`update reception_items set excess_decision = ${answer}, excess_decision_id = case when id = ${itemId} then ${id}::uuid else gen_random_uuid() end, excess_decided_by = ${userId}, excess_decided_at = now()
    where ${answer === 'duplicate' ? sql`reception_id = ${reception_id} and excess_quantity > 0` : sql`id = ${itemId}`}`);
  await tx.execute(sql`update receptions set needs_review = exists (select 1 from reception_items where reception_id = ${reception_id} and excess_quantity > 0 and excess_decision is null) where id = ${reception_id}`);
}
