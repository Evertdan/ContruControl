import { sql, type SQL } from 'drizzle-orm';
import { AppError } from '@/core/shared/errors';
import type { Page } from '@/lib/server/page';
import type { Letterhead } from '@/lib/server/pdf';
import { plain } from './clients';
import { letterhead } from './quotes';
import type { Kind, Saved } from './records';
import type { Transaction } from './tenant';

/** A delivery that was voided with a reason, or registered twice. It stays in the history and counts for nothing. */
export const isVoided = (receptionId: ReturnType<typeof sql>) => sql`(exists (select 1 from receptions v where v.id = ${receptionId} and v.voided_at is not null) or exists (select 1 from reception_items v where v.reception_id = ${receptionId} and v.excess_decision = 'duplicate'))`;
/** What the line `r` of a delivery already charged to the line `i` of its order, also what came over it and is owed. */
export const charged = sql`(r.total_cents + case when r.excess_decision = 'arrived' then round(r.excess_quantity * i.unit_price_cents) else 0 end)`;
/** How the lines of an order go when something new is saved and their order changes its money. What is already saved keeps its own order. Without a position, as in the oldest orders, by what they are worth: their id is random. */
export const lineOrder = (alias: 'i' | 'o') => sql.join(['position', 'unit_price_cents', 'total_cents', 'id'].map((name) => sql`${sql.identifier(alias)}.${sql.identifier(name)}`), sql`, `);
/** What `tax`, the VAT of the account of a delivery, has of some of its lines `r`. */
export const taxOfLines = (tax: SQL, receptionId: SQL, some: SQL) => sql`(
  select coalesce(round(${tax}::numeric * sum(${charged}) filter (where ${some}) / nullif(sum(${charged}), 0)), 0) from reception_items r join purchase_order_items i on i.id = r.order_item_id where r.reception_id = ${receptionId})`;
/** What a line `i` of an order still has to charge, without VAT: its total less what each delivery already registered, so that both always add up to the order. */
const left = sql`(i.total_cents - (select coalesce(sum(${charged}), 0) from reception_items r where r.order_item_id = i.id and not ${isVoided(sql`r.reception_id`)}))`;
/** Whether the project does not recover the VAT of its materials: then it is a cost. No project is a warehouse. */
export const isExempt = (projectId: SQL) => sql`exists (select 1 from projects x where x.id = ${projectId} and x.tax_kind = 'exempt')`;
/** What a line `i` of an order `o` still commits. An exempt project adds the VAT of each line: a forecast, which may differ by a cent from what is charged. */
export const committed = sql`round(${left} * (1 + case when ${isExempt(sql`o.project_id`)} then o.tax_rate else 0 end))`;
export const isCommitted = sql`o.status in ('approved', 'partial') and i.quantity > i.received_quantity`;

export type OrderFields = {
  supplier_id: string; project_id: string | null; location_id: string; required_date: string | null; notes: string | null;
  tax_rate: string; subtotal_cents: number; tax_cents: number; total_cents: number;
};
export type OrderStatus = 'draft' | 'pending_approval' | 'approved' | 'partial' | 'received' | 'closed' | 'rejected' | 'cancelled';
export type Order = Omit<Saved<OrderFields>, 'archived_at'> & { status: OrderStatus; folio: string | null; status_reason: string | null; created_by: string; submitted_by: string | null; decided_by: string | null; required_approver: 'manager' | 'admin' | null };
export const orders: Kind<OrderFields> = {
  table: 'purchase_orders',
  entityType: 'purchase_order',
  action: 'order.update',
  fields: ['supplier_id', 'project_id', 'location_id', 'required_date', 'notes', 'tax_rate', 'subtotal_cents', 'tax_cents', 'total_cents'],
  columns: sql.raw(`id, version, status, folio, status_reason, created_by, submitted_by, decided_by, required_approver, supplier_id, project_id, location_id, required_date::text as required_date, notes, trim_scale(tax_rate)::text as tax_rate,
    subtotal_cents::float8 as subtotal_cents, tax_cents::float8 as tax_cents, total_cents::float8 as total_cents`),
  messages: { missing: 'No encontramos este pedido.', duplicate: 'Ese pedido ya existe con otros datos.', changed: 'Alguien cambió este pedido. Revisa los datos actuales.' },
};

/** The name, the unit and the price are the ones of when it was ordered, whatever the catalog says later. */
export type OrderItem = { id: string; product_id: string; budget_category_id: string | null; product_name: string; unit: string; quantity: string; unit_price_cents: number; total_cents: number };
export async function orderItems(tx: Transaction, orderId: string): Promise<(OrderItem & { budget_category: string | null; received_quantity: string })[]> {
  const { rows } = await tx.execute<OrderItem & { budget_category: string | null; received_quantity: string }>(sql`
    select i.id, i.product_id, i.budget_category_id, c.name as budget_category, i.product_name, i.unit, trim_scale(i.quantity)::text as quantity, i.unit_price_cents::float8 as unit_price_cents, i.total_cents::float8 as total_cents,
      trim_scale(i.received_quantity)::text as received_quantity
    from purchase_order_items i left join budget_categories c on c.id = i.budget_category_id where i.order_id = ${orderId} order by i.position, i.id`);
  return rows;
}

export async function replaceOrderItems(tx: Transaction, { organizationId, userId }: { organizationId: string; userId: string }, orderId: string, items: OrderItem[]): Promise<void> {
  await tx.execute(sql`delete from purchase_order_items where order_id = ${orderId}`);
  const { rowCount } = await tx.execute(sql`
    insert into purchase_order_items (id, organization_id, created_by, order_id, product_id, budget_category_id, product_name, unit, quantity, unit_price_cents, total_cents, position)
    select i.id, ${organizationId}, ${userId}, ${orderId}, i.product_id, i.budget_category_id, i.product_name, i.unit, i.quantity, i.unit_price_cents, i.total_cents, i.position
    from rows from (jsonb_to_recordset(${JSON.stringify(items)}::jsonb) as (id uuid, product_id uuid, budget_category_id uuid, product_name text, unit text, quantity numeric, unit_price_cents bigint, total_cents bigint))
      with ordinality as i(id, product_id, budget_category_id, product_name, unit, quantity, unit_price_cents, total_cents, position) on conflict (id) do nothing`);
  if (rowCount !== items.length) throw new AppError('IDEMPOTENCY_CONFLICT', 'Un renglón ya existe en otro pedido.');
}

export const orderGroups = { all: null, draft: ['draft', 'rejected'], pending_approval: ['pending_approval'], to_receive: ['approved', 'partial'], received: ['received', 'closed'] } satisfies Record<string, OrderStatus[] | null>;
export type OrderFilter = { status: keyof typeof orderGroups; q: string; project_id?: string | undefined; supplier_id?: string | undefined; projectIds?: string[] | undefined };
/** A warehouse is of the whole company, and so are its orders. */
const reached = ({ projectIds, project_id, supplier_id }: Omit<OrderFilter, 'status' | 'q'>) => sql`
  ${projectIds ? sql`(o.project_id is null or o.project_id = any(${sql.param(projectIds)}::uuid[]))` : sql`true`} ${project_id ? sql`and o.project_id = ${project_id}` : sql``} ${supplier_id ? sql`and o.supplier_id = ${supplier_id}` : sql``}`;

export type ListedOrder = Pick<Order, 'id' | 'folio' | 'status' | 'supplier_id' | 'project_id' | 'required_date' | 'total_cents' | 'version'> & { supplier: string; place_name: string };
/** The newest first. */
export async function listOrders(tx: Transaction, { after, limit }: Page, { status, q, ...reach }: OrderFilter): Promise<(ListedOrder & { place: string })[]> {
  const group = orderGroups[status];
  const { rows } = await tx.execute<ListedOrder & { place: string }>(sql`
    select o.id, o.folio, o.status, o.supplier_id, s.name as supplier, o.project_id, coalesce(p.name, l.name) as place_name, o.required_date::text as required_date, o.total_cents::float8 as total_cents, o.version,
      to_char(o.created_at at time zone 'utc', 'YYYY-MM-DD HH24:MI:SS.US') as place
    from purchase_orders o join suppliers s on s.id = o.supplier_id join inventory_locations l on l.id = o.location_id left join projects p on p.id = o.project_id
    where ${reached(reach)} ${group ? sql`and o.status = any(${sql.param(group)}::text[])` : sql``}
      ${q ? sql`and (position(${plain(sql`${q}::text`)} in ${plain(sql`s.name`)}) > 0 or position(${plain(sql`${q}::text`)} in ${plain(sql`coalesce(o.folio, '')`)}) > 0)` : sql``}
      ${after ? sql`and (to_char(o.created_at at time zone 'utc', 'YYYY-MM-DD HH24:MI:SS.US'), o.id) < (${after[0]}, ${after[1]}::uuid)` : sql``} order by place desc, o.id desc limit ${limit + 1}`);
  return rows;
}

/** Of the same projects and supplier, whatever the status that is shown. */
export async function countOrders(tx: Transaction, reach: Omit<OrderFilter, 'status' | 'q'>): Promise<{ pending_approval: number; to_receive: number }> {
  const { rows } = await tx.execute<{ pending_approval: number; to_receive: number }>(sql`
    select count(*) filter (where o.status = 'pending_approval')::int as pending_approval, count(*) filter (where o.status in ('approved', 'partial'))::int as to_receive from purchase_orders o where ${reached(reach)}`);
  return rows[0]!;
}

export type OrderDetails = { supplier: { name: string; contact_name: string | null; phone: string | null; email: string | null; credit_days: number }; place_name: string; created_at: string; author: string | null; approved_at: string | null; approver: string | null };
export async function orderDetails(tx: Transaction, id: string): Promise<OrderDetails> {
  const { rows } = await tx.execute<OrderDetails>(sql`
    select json_build_object('name', s.name, 'contact_name', s.contact_name, 'phone', s.phone, 'email', s.email, 'credit_days', s.credit_days) as supplier, coalesce(p.name, l.name) as place_name,
      to_char(o.created_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as created_at, (select name from team_members m where m.user_id = o.created_by limit 1) as author,
      to_char(o.approved_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as approved_at, (select name from team_members m where m.user_id = o.approved_by limit 1) as approver
    from purchase_orders o join suppliers s on s.id = o.supplier_id join inventory_locations l on l.id = o.location_id left join projects p on p.id = o.project_id where o.id = ${id}`);
  return rows[0]!;
}

/** What cancelling it gives back to the budget. */
export const committedOf = async (tx: Transaction, id: string): Promise<number> =>
  (await tx.execute<{ cents: number }>(sql`select coalesce(sum(${committed}), 0)::float8 as cents from purchase_order_items i join purchase_orders o on o.id = i.order_id where o.id = ${id} and ${isCommitted}`)).rows[0]!.cents;

/** The orders that a phone keeps: what is still open, and what changed lately. */
export async function ordersAfter(tx: Transaction, after: string, limit: number, days: number, projectIds?: string[], only = false): Promise<string[]> {
  const mine = sql`o.project_id = any(${sql.param(projectIds ?? [])}::uuid[])`;
  const { rows } = await tx.execute<{ id: string }>(sql`
    select o.id from purchase_orders o where o.id > ${after}::uuid and (o.status in ('draft', 'rejected', 'pending_approval', 'approved', 'partial') or o.updated_at > now() - ${days}::int * interval '1 day')
      ${!projectIds ? sql`` : only ? sql`and ${mine}` : sql`and (o.project_id is null or ${mine})`} order by o.id limit ${limit}`);
  return rows.map(({ id }) => id);
}

/** The version of an order whose last content came from the queue of this phone. The rows of one transaction have the same time. */
export async function versionLeftByPhone(tx: Transaction, id: string, { userId, deviceId }: { userId: string; deviceId: string }): Promise<number | undefined> {
  const { rows } = await tx.execute<{ version: number }>(sql`
    select o.version from purchase_orders o cross join lateral (select created_by, created_at from audit_log where entity_type = 'purchase_order' and entity_id = o.id and action = 'order.update' order by created_at desc limit 1) a
    where o.id = ${id} and a.created_by = ${userId} and exists (select 1 from sync_operations s where s.user_id = ${userId} and s.device_id = ${deviceId} and s.created_at = a.created_at)`);
  return rows[0]?.version;
}

export type PrintedOrder = Pick<OrderFields, 'required_date' | 'notes' | 'tax_rate' | 'subtotal_cents' | 'tax_cents' | 'total_cents'> & {
  folio: string; approved_on: string | null; supplier: string; contact_name: string | null; place_name: string; address: string | null; company: Letterhead; items: Pick<OrderItem, 'product_name' | 'unit' | 'quantity' | 'unit_price_cents' | 'total_cents'>[];
};
/** Only what the paper shows, so nothing else draws it again. A supplier only gets an order that was approved. */
export async function findPrintedOrder(tx: Transaction, id: string): Promise<PrintedOrder | undefined> {
  const { rows } = await tx.execute<PrintedOrder>(sql`
    select d.folio, (d.approved_at at time zone o.timezone)::date::text as approved_on, s.name as supplier, s.contact_name, coalesce(p.name, l.name) as place_name, p.location as address, ${letterhead} as company, d.required_date::text as required_date, d.notes,
      trim_scale(d.tax_rate)::text as tax_rate, d.subtotal_cents::float8 as subtotal_cents, d.tax_cents::float8 as tax_cents, d.total_cents::float8 as total_cents,
      (select json_agg(json_build_object('product_name', i.product_name, 'unit', i.unit, 'quantity', trim_scale(i.quantity)::text, 'unit_price_cents', i.unit_price_cents, 'total_cents', i.total_cents) order by i.position, i.id) from purchase_order_items i where i.order_id = d.id) as items
    from purchase_orders d join suppliers s on s.id = d.supplier_id join inventory_locations l on l.id = d.location_id left join projects p on p.id = d.project_id join organizations o on o.id = d.organization_id
    where d.id = ${id} and d.status in ('approved', 'partial', 'received', 'closed')`);
  return rows[0];
}

export type Shared = { at: string; by: string | null; channel: string };
/** The last time that somebody sent it to the supplier. */
export async function lastShared(tx: Transaction, id: string): Promise<Shared | null> {
  const { rows } = await tx.execute<Shared>(sql`
    select to_char(a.created_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as at, (select name from team_members m where m.user_id = a.created_by limit 1) as by, a.changes->'channel'->>'to' as channel
    from audit_log a where a.entity_type = 'purchase_order' and a.entity_id = ${id} and a.action = 'order.share' order by a.created_at desc limit 1`);
  return rows[0] ?? null;
}

/** The price of a line `i` of the product `p` that counts for the limits, and the total of the lines with one price. */
const highest = (userId: string) => sql`greatest(i.unit_price_cents, p.current_price_cents, (select h.price_cents from product_prices h where h.product_id = p.id and h.created_by <> ${userId} order by h.created_at desc, h.id desc limit 1))`;
const sumOf = (price: SQL) => sql`round(coalesce(sum(round(i.quantity * ${price})), 0) * (1 + o.tax_rate))`;

/**
 * What an order counts for the limits: its total, or with the prices of the catalog if someone wrote lower ones.
 * The last price that somebody else recorded counts too, or lowering the catalog first would avoid the approval.
 */
const worth = (userId: string) => sql`greatest(o.total_cents, (
  select ${sumOf(highest(userId))} from purchase_order_items i join products p on p.id = i.product_id where i.order_id = o.id))::float8`;
export async function worthOf(tx: Transaction, id: string, userId: string): Promise<number> {
  const { rows } = await tx.execute<{ worth: number }>(sql`select ${worth(userId)} as worth from purchase_orders o where o.id = ${id}`);
  return rows[0]!.worth;
}
/**
 * Whether a manager who did not make this order raised it, and nobody has taken it back since to what it was. The activity has the
 * lines before and after each correction. Both the total as written and what it counts for the limits are looked at, or a low price would hide it.
 */
export async function isRaisedByManager(tx: Transaction, id: string, userId: string): Promise<boolean> {
  // The places in each line are the ones that `linesOf` writes.
  const totals = (side: 'from' | 'to') => sql`(
    select array[${sumOf(sql`i.unit_price_cents`)}, ${sumOf(highest(userId))}] from jsonb_array_elements((a.changes->'lines'->>${side}::text)::jsonb) l
      cross join lateral (select (l->>1)::uuid as product_id, (l->>5)::numeric as quantity, (l->>6)::bigint as unit_price_cents) i join products p on p.id = i.product_id)`;
  const { rows } = await tx.execute<{ raised: boolean }>(sql`
    with edits as materialized (
      select a.created_by, a.created_at, o.created_by as author, ${totals('from')} as before, ${totals('to')} as after
      from purchase_orders o join audit_log a on a.entity_type = 'purchase_order' and a.entity_id = o.id and a.action = 'order.update' and jsonb_exists(a.changes, 'lines') where o.id = ${id})
    select exists (select 1 from edits e, generate_series(1, 2) as way
      where e.after[way] > e.before[way] and e.created_by <> e.author and not exists (select 1 from team_members m where m.user_id = e.created_by and m.role = 'admin')
        and not exists (select 1 from edits l where l.created_at > e.created_at and l.after[way] <= e.before[way])) as raised`);
  return rows[0]!.raised;
}

/**
 * Whether it has a product that who made, corrected or sends the order registered, and whose price nobody else confirmed: by
 * recording one, or by authorizing an order at a price that the catalog had. Or registering a material again, cheaper, would avoid the approval.
 */
export async function hasOwnPrice(tx: Transaction, id: string, userId: string): Promise<boolean> {
  const { rows } = await tx.execute(sql`
    select 1 from purchase_orders o join purchase_order_items i on i.order_id = o.id join products p on p.id = i.product_id
    where o.id = ${id} and (p.created_by in (o.created_by, ${userId})
        or exists (select 1 from audit_log a where a.entity_type = 'purchase_order' and a.entity_id = o.id and a.action = 'order.update' and a.created_by = p.created_by and jsonb_exists(a.changes, 'lines')))
      and not exists (select 1 from product_prices h where h.product_id = p.id and h.created_by <> p.created_by)
      and not exists (select 1 from purchase_order_items x join purchase_orders d on d.id = x.order_id
        where x.product_id = p.id and x.unit_price_cents in (select h.price_cents from product_prices h where h.product_id = p.id and h.price_cents <= p.current_price_cents) and d.required_approver is not null and d.approved_by <> p.created_by) limit 1`);
  return rows.length > 0;
}
/** What this person already ordered that day for the same project, without what was refused or cancelled. */
export async function orderedOn(tx: Transaction, { userId, projectId, day }: { userId: string; projectId: string | null; day: string }): Promise<number> {
  const { rows } = await tx.execute<{ total: number }>(sql`
    select coalesce(sum(${worth(userId)}), 0)::float8 as total from purchase_orders o
    where submitted_by = ${userId} and submitted_on = ${day} and project_id is not distinct from ${projectId}::uuid and status in ('pending_approval', 'approved', 'partial', 'received', 'closed')`);
  return rows[0]!.total;
}

export async function saveSubmission(tx: Transaction, id: string, { folio, required_approver, userId, today }: { folio: string; required_approver: 'manager' | 'admin' | null; userId: string; today: string }): Promise<void> {
  await tx.execute(sql`
    update purchase_orders set folio = ${folio}, required_approver = ${required_approver}, submitted_by = ${userId}, submitted_on = ${today}, status_reason = null, decided_by = null,
      status = ${required_approver ? 'pending_approval' : 'approved'}, approved_by = ${required_approver ? null : userId}, approved_at = ${required_approver ? null : sql`now()`} where id = ${id}`);
}

export async function saveOrderDecision(tx: Transaction, id: string, { status, reason, userId }: { status: 'approved' | 'rejected'; reason: string | null; userId: string }): Promise<void> {
  await tx.execute(sql`
    update purchase_orders set status = ${status}, status_reason = ${reason}, decided_by = ${userId}, approved_by = ${reason ? null : userId}, approved_at = ${reason ? null : sql`now()`} where id = ${id}`);
}

/** Also the voided ones: their history needs the lines of the order. */
export async function hasReceptions(tx: Transaction, id: string): Promise<boolean> {
  return (await tx.execute(sql`select 1 from receptions where order_id = ${id} limit 1`)).rows.length > 0;
}
/** Whether some delivery still counts. */
export async function hasValidReceptions(tx: Transaction, id: string): Promise<boolean> {
  return (await tx.execute(sql`select 1 from receptions r where r.order_id = ${id} and not ${isVoided(sql`r.id`)} limit 1`)).rows.length > 0;
}

export async function saveReopenedOrder(tx: Transaction, id: string): Promise<void> {
  await tx.execute(sql`
    update purchase_orders set status = 'draft', status_reason = null, required_approver = null, submitted_by = null, submitted_on = null, decided_by = null, approved_by = null, approved_at = null where id = ${id}`);
}

export async function saveCancelledOrder(tx: Transaction, id: string, { reason, userId }: { reason: string; userId: string }): Promise<void> {
  await tx.execute(sql`update purchase_orders set status = 'cancelled', status_reason = ${reason}, decided_by = ${userId} where id = ${id}`);
}
