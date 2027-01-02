import { type SQL, sql } from 'drizzle-orm';
import type { TaxKind } from '@/core/shared/tax-kind';
import type { Page } from '@/lib/server/page';
import { plain } from './clients';
import { taxOfLines } from './orders';
import type { receivableViews } from './receivables';
import type { Kind } from './records';
import type { Transaction } from './tenant';
import { type Owner, returnCost } from './transactions';

/** What the company owes to a supplier for something that it received. What is overdue is not a status: the date says it. `tax_kind` is the one of the project; a warehouse has none. */
export type Payable = {
  id: string; version: number; supplier_id: string; supplier: string; project_id: string | null; project_name: string | null; tax_kind: TaxKind | null; order_id: string | null; order_folio: string | null; due_date: string;
  subtotal_cents: number; tax_cents: number; total_cents: number; paid_cents: number; pending_cents: number; status: 'open' | 'partial' | 'paid' | 'cancelled';
};
const payables = sql`
  select a.id, a.version, a.supplier_id, s.name as supplier, a.project_id, p.name as project_name, p.tax_kind, o.id as order_id, o.folio as order_folio, a.due_date::text as due_date, a.subtotal_cents::float8 as subtotal_cents, a.tax_cents::float8 as tax_cents,
    a.total_cents::float8 as total_cents, a.paid_cents::float8 as paid_cents, (case when a.status = 'cancelled' then 0 else a.total_cents - a.paid_cents end)::float8 as pending_cents, a.status`;
const from = sql`from payables a join suppliers s on s.id = a.supplier_id left join projects p on p.id = a.project_id left join receptions r on r.id = a.reception_id left join purchase_orders o on o.id = r.order_id`;

/** With `lock`, no other payment changes the balance until the transaction ends. */
export async function findPayable(tx: Transaction, id: string, lock = false): Promise<Payable | undefined> {
  return (await tx.execute<Payable>(sql`${payables} ${from} where a.id = ${id} ${lock ? sql`for update of a` : sql``}`)).rows[0];
}

export type PayableFilter = { view: (typeof receivableViews)[number]; q: string; project_id?: string | undefined; supplier_id?: string | undefined };
const isOwed = sql`a.status in ('open', 'partial')`;
const isSoon = (today: string) => sql`a.due_date between ${today}::date and ${today}::date + 7`;
const reached = ({ project_id, supplier_id }: Omit<PayableFilter, 'view' | 'q'>) => sql`${project_id ? sql`a.project_id = ${project_id}` : sql`true`} ${supplier_id ? sql`and a.supplier_id = ${supplier_id}` : sql``}`;

/** The first to be due goes first. */
export async function listPayables(tx: Transaction, { after, limit }: Page, { view, q, ...reach }: PayableFilter, today: string): Promise<(Payable & { due: 'overdue' | 'soon' | 'later' | null })[]> {
  const views = { pending: isOwed, overdue: sql`${isOwed} and a.due_date < ${today}`, upcoming: sql`${isOwed} and a.due_date >= ${today}`, paid: sql`a.status = 'paid'`, cancelled: sql`a.status = 'cancelled'`, all: sql`true` };
  const found = [sql`s.name`, sql`p.name`, sql`o.folio`].map((column) => sql`position(${plain(sql`${q}::text`)} in ${plain(sql`coalesce(${column}, '')`)}) > 0`);
  const { rows } = await tx.execute<Payable & { due: 'overdue' | 'soon' | 'later' | null }>(sql`
    ${payables}, case when not (${isOwed}) then null when a.due_date < ${today} then 'overdue' when ${isSoon(today)} then 'soon' else 'later' end as due
    ${from} where ${reached(reach)} and ${views[view]} ${q ? sql`and (${sql.join(found, sql` or `)})` : sql``} ${after ? sql`and (a.due_date::text, a.id) > (${after[0]}, ${after[1]}::uuid)` : sql``}
    order by a.due_date, a.id limit ${limit + 1}`);
  return rows;
}

export type PayableTotals = Record<'pending' | 'overdue' | 'soon', { count: number; cents: number }>;
/** What is owed today. The view and the search do not change it. */
export async function totalPayables(tx: Transaction, reach: Omit<PayableFilter, 'view' | 'q'>, today: string): Promise<PayableTotals> {
  const total = (condition: ReturnType<typeof sql>) => sql`json_build_object('count', count(*) filter (where ${condition}), 'cents', coalesce(sum(a.total_cents - a.paid_cents) filter (where ${condition}), 0))`;
  const { rows } = await tx.execute<PayableTotals>(sql`select ${total(sql`true`)} as pending, ${total(sql`a.due_date < ${today}`)} as overdue, ${total(isSoon(today))} as soon from payables a where ${isOwed} and ${reached(reach)}`);
  return rows[0]!;
}

/** `transaction_id` is the money that went out, where its receipts are. */
export type OutgoingPayment = { id: string; version: number; paid_on: string; amount_cents: number; payment_method: string; transaction_id: string | null; cancelled_at: string | null; cancel_reason: string | null };
/** The newest first, also the cancelled ones. */
export async function paymentsOfPayable(tx: Transaction, id: string): Promise<OutgoingPayment[]> {
  const { rows } = await tx.execute<OutgoingPayment>(sql`
    select m.id, m.version, m.paid_on::text as paid_on, m.amount_cents::float8 as amount_cents, m.payment_method, t.id as transaction_id, to_char(m.cancelled_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as cancelled_at, m.cancel_reason
    from payable_payments m left join transactions t on t.source_type = 'payable_payment' and t.source_id = m.id where m.payable_id = ${id} order by m.paid_on desc, m.created_at desc`);
  return rows;
}

export type PaymentFields = { payable_id: string; paid_on: string; amount_cents: number; subtotal_cents: number; tax_cents: number; payment_method: string; /** The VAT that a delivery to a warehouse does not recover because of this payment. */ lost_tax_cents: number; /** Its VAT that is of fuel, whatever the method, and the lines of the delivery that were fuel then. */ fuel_tax_cents: number; fuel_lines: string[] };
export const outgoing: Kind<PaymentFields> = {
  table: 'payable_payments',
  entityType: 'payable',
  action: 'order.pay',
  fields: ['payable_id', 'paid_on', 'amount_cents', 'subtotal_cents', 'tax_cents', 'payment_method', 'lost_tax_cents', 'fuel_tax_cents', 'fuel_lines'],
  columns: sql`id, version, payable_id, paid_on::text as paid_on, amount_cents::float8 as amount_cents, subtotal_cents::float8 as subtotal_cents, tax_cents::float8 as tax_cents, payment_method, lost_tax_cents::float8 as lost_tax_cents, fuel_tax_cents::float8 as fuel_tax_cents, fuel_lines`,
  messages: { missing: 'No encontramos este pago.', duplicate: 'Ese pago ya existe con otros datos.', changed: 'Alguien cambió este pago. Revisa los datos actuales.' },
};

/** The payments that count, each one with its part without VAT. */
export async function validPayments(tx: Transaction, id: string): Promise<{ amount: bigint; subtotal: bigint }[]> {
  const { rows } = await tx.execute<{ amount: string; subtotal: string }>(sql`select amount_cents as amount, subtotal_cents as subtotal from payable_payments where payable_id = ${id} and cancelled_at is null`);
  return rows.map(({ amount, subtotal }) => ({ amount: BigInt(amount), subtotal: BigInt(subtotal) }));
}

/**
 * What of an account is fuel now, by the mark of each product: its lines, its VAT and how much of it the valid payments already took, as `splitPayment` asks for them.
 * A payment from before the marks changed counts with the proportion of now: nobody loses later what was already paid.
 */
export async function fuelOf(tx: Transaction, id: string): Promise<{ lines: string[]; tax_cents: number; paid: { amount: bigint; subtotal: bigint }[] }> {
  const { rows } = await tx.execute<{ lines: string[]; tax_cents: number; paid: { amount: number; subtotal: number }[] }>(sql`
    select m.lines, f.tax::float8 as tax_cents, (select coalesce(json_agg(json_build_object('amount', p.tax_cents, 'subtotal', case when p.fuel_lines = m.lines then p.fuel_tax_cents else round(p.tax_cents * f.tax / a.tax_cents) end)), '[]')
      from payable_payments p where p.payable_id = a.id and p.cancelled_at is null and p.tax_cents > 0) as paid
    from payables a cross join lateral (select array(select r.id from reception_items r join purchase_order_items i on i.id = r.order_item_id join products d on d.id = i.product_id where r.reception_id = a.reception_id and d.is_fuel order by r.id) as lines) m
      cross join lateral (select ${taxOfLines(sql`a.tax_cents`, sql`a.reception_id`, sql`r.id = any(m.lines)`)} as tax) f where a.id = ${id}`);
  const { paid, ...fuel } = rows[0]!;
  return { ...fuel, paid: paid.map(({ amount, subtotal }) => ({ amount: BigInt(amount), subtotal: BigInt(subtotal) })) };
}

/** The status is always what the valid payments add up to; a cancelled account stays so. */
export async function updateOwed(tx: Transaction, id: string): Promise<void> {
  await tx.execute(sql`
    update payables a set paid_cents = p.paid, status = case when a.status = 'cancelled' then a.status when p.paid = 0 then 'open' when p.paid < a.total_cents then 'partial' else 'paid' end
    from (select coalesce(sum(amount_cents), 0) as paid from payable_payments where payable_id = ${id} and cancelled_at is null) p where a.id = ${id}`);
}

/** Nothing else moves: the material arrived, so its stock and its cost stay. */
export async function cancelPayableAccount(tx: Transaction, id: string): Promise<void> {
  await tx.execute(sql`update payables set status = 'cancelled' where id = ${id}`);
}

/** What was answered about the invoice of a payment. */
export async function hadInvoice(tx: Transaction, id: string): Promise<boolean> {
  return (await tx.execute<{ has_invoice: boolean }>(sql`select has_invoice from transactions where source_type = 'payable_payment' and source_id = ${id}`)).rows[0]!.has_invoice;
}

/**
 * Charges to the project the VAT of a payment that is not recovered. Each part of the budget takes it as its delivery cost, also with what came over the order.
 * With `only`, it is of those lines of the delivery. Rounding what is accumulated, the parts always add up to it. The unique source prevents charging it twice.
 */
export async function chargePaidVat(tx: Transaction, { organizationId, userId }: Owner, { id, project_id }: Payable, paid: { transaction_id: string; paid_on: string; tax_cents: number; only?: string[] | undefined }): Promise<void> {
  const partOf = (accumulated: SQL) => sql`round(${paid.tax_cents}::numeric * (${accumulated}) / sum(cents) over ())`;
  const upTo = sql`sum(cents) over (order by position, cents, line)`;
  await tx.execute(sql`
    with lines as (select e.budget_category_id as line, sum(e.amount_cents) as cents, min(o.position) as position
        from payables a join reception_items r on r.reception_id = a.reception_id join purchase_order_items o on o.id = r.order_item_id
          join cost_entries e on e.source_type = 'reception_item' and e.source_id in (r.id, r.excess_decision_id)
        where a.id = ${id} ${paid.only ? sql`and r.id = any(${sql.param(paid.only)}::uuid[])` : sql``} group by e.budget_category_id),
      parts as (select line, ${partOf(upTo)} - ${partOf(sql`${upTo} - cents`)} as cents from lines)
    insert into cost_entries (id, organization_id, created_by, project_id, budget_category_id, category, occurred_on, amount_cents, source_type, source_id)
    select gen_random_uuid(), ${organizationId}, ${userId}, ${project_id}, line, 'materials', ${paid.paid_on}, cents, 'transaction', ${paid.transaction_id} from parts where cents <> 0`);
}

/** The payment and the money that went out stay, each one with the reason. The project gets back the VAT that it added. */
export async function cancelOutgoing(tx: Transaction, { organizationId, userId }: Owner, id: string, reason: string): Promise<void> {
  await tx.execute(sql`update payable_payments set cancelled_at = now(), cancel_reason = ${reason} where id = ${id}`);
  const { rows } = await tx.execute<{ id: string }>(sql`update transactions set status = 'cancelled', decision_reason = ${reason}, decided_by = ${userId}, decided_at = now() where source_type = 'payable_payment' and source_id = ${id} returning id`);
  await returnCost(tx, { organizationId, userId }, rows[0]!.id);
}
