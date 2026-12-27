import { sql } from 'drizzle-orm';
import type { Page } from '@/lib/server/page';
import { plain } from './clients';
import type { receivableViews } from './receivables';
import type { Transaction } from './tenant';

/** What the company owes to a supplier for something that it received. What is overdue is not a status: the date says it. */
export type Payable = {
  id: string; version: number; supplier_id: string; supplier: string; project_id: string | null; project_name: string | null; order_id: string | null; order_folio: string | null; due_date: string;
  subtotal_cents: number; tax_cents: number; total_cents: number; paid_cents: number; pending_cents: number; status: 'open' | 'partial' | 'paid' | 'cancelled';
};
const payables = sql`
  select a.id, a.version, a.supplier_id, s.name as supplier, a.project_id, p.name as project_name, o.id as order_id, o.folio as order_folio, a.due_date::text as due_date, a.subtotal_cents::float8 as subtotal_cents, a.tax_cents::float8 as tax_cents,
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
