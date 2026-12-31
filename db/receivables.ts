import { sql } from 'drizzle-orm';
import type { Page } from '@/lib/server/page';
import type { Letterhead } from '@/lib/server/pdf';
import { plain } from './clients';
import { letterhead } from './quotes';
import type { Kind } from './records';
import type { Transaction } from './tenant';

export type ReceivableStatus = 'open' | 'partial' | 'paid' | 'cancelled';
/** What somebody owes to the company. What is overdue is not a status: the date says it. */
export type Receivable = {
  id: string; version: number; client_id: string | null; debtor_name: string; project_id: string | null; source_type: 'advance' | 'estimate' | 'asset_rental' | 'other'; description: string; due_date: string;
  subtotal_cents: number; tax_cents: number; total_cents: number; /** What settles the account: the money and the tax that was withheld. */ paid_cents: number; /** The part of it that never came in as money. */ withheld_cents: number; pending_cents: number; status: ReceivableStatus;
};
const columns = sql`id, version, client_id, debtor_name, project_id, source_type, description, due_date::text as due_date, subtotal_cents::float8 as subtotal_cents, tax_cents::float8 as tax_cents, total_cents::float8 as total_cents,
  paid_cents::float8 as paid_cents, withheld_cents::float8 as withheld_cents, (case when status = 'cancelled' then 0 else total_cents - paid_cents end)::float8 as pending_cents, status`;
type Details = Pick<Receivable, 'description' | 'due_date'>;
export type AccountFields = Details & Pick<Receivable, 'client_id' | 'debtor_name' | 'project_id' | 'source_type' | 'subtotal_cents' | 'tax_cents' | 'total_cents'>;
const base = { table: 'receivables', entityType: 'receivable' as const, columns, messages: { missing: 'No encontramos esta cuenta por cobrar.', duplicate: 'Esa cuenta ya existe con otros datos.', changed: 'Alguien cambió esta cuenta. Revisa los datos actuales.' } };
export const receivables: Kind<AccountFields> = { ...base, action: 'income.create', fields: ['client_id', 'debtor_name', 'project_id', 'source_type', 'description', 'due_date', 'subtotal_cents', 'tax_cents', 'total_cents'] };
/** What can change later: another amount is another account. */
export const receivableDetails: Kind<Details> = { ...base, action: 'income.update', fields: ['description', 'due_date'] };

/** `amount_cents` is the money, with its VAT and without the tax that the client withheld. */
export type PaymentFields = { receivable_id: string; paid_on: string; amount_cents: number; withheld_cents: number; subtotal_cents: number; tax_cents: number; payment_method: string };

export const collections: Kind<PaymentFields> = {
  table: 'receivable_payments',
  entityType: 'receivable',
  action: 'income.create',
  fields: ['receivable_id', 'paid_on', 'amount_cents', 'withheld_cents', 'subtotal_cents', 'tax_cents', 'payment_method'],
  columns: sql`id, version, receivable_id, paid_on::text as paid_on, amount_cents::float8 as amount_cents, withheld_cents::float8 as withheld_cents, subtotal_cents::float8 as subtotal_cents, tax_cents::float8 as tax_cents, payment_method`,
  messages: { missing: 'No encontramos este cobro.', duplicate: 'Ese cobro ya existe con otros datos.', changed: 'Alguien cambió este cobro. Revisa los datos actuales.' },
};

/** With `lock`, no other payment changes the balance until the transaction ends. */
export async function findReceivable(tx: Transaction, id: string, lock = false): Promise<Receivable | undefined> {
  const { rows } = await tx.execute<Receivable>(sql`
    select ${columns}
    from receivables where id = ${id} ${lock ? sql`for update` : sql``}`);
  return rows[0];
}

/** What each payment that counts settles, with what was withheld, and its part without VAT. */
export async function activePayments(tx: Transaction, receivableId: string): Promise<{ amount: bigint; subtotal: bigint }[]> {
  const { rows } = await tx.execute<{ amount: string; subtotal: string }>(sql`select amount_cents + withheld_cents as amount, subtotal_cents + withheld_cents as subtotal from receivable_payments where receivable_id = ${receivableId} and cancelled_at is null`);
  return rows.map(({ amount, subtotal }) => ({ amount: BigInt(amount), subtotal: BigInt(subtotal) }));
}

/** The status is always what the valid payments add up to, also in the estimate that it charges; nobody sets it by hand. */
export async function updateBalance(tx: Transaction, id: string): Promise<void> {
  await tx.execute(sql`
    update receivables r set paid_cents = p.paid, withheld_cents = p.withheld, status = case when p.paid = 0 then 'open' when p.paid < r.total_cents then 'partial' else 'paid' end
    from (select coalesce(sum(amount_cents + withheld_cents), 0) as paid, coalesce(sum(withheld_cents), 0) as withheld from receivable_payments where receivable_id = ${id} and cancelled_at is null) p where r.id = ${id}`);
  await tx.execute(sql`
    update estimates e set status = case when r.status = 'paid' then 'paid' else 'approved' end
    from receivables r where r.id = ${id} and r.source_type = 'estimate' and e.id = r.source_id and e.status in ('approved', 'paid') and (r.status = 'paid') <> (e.status = 'paid')`);
}

/** What the client settled of a project without VAT, or only of its advances. What was withheld counts: nobody owes it. */
export async function collectedOf(tx: Transaction, projectId: string, source?: Receivable['source_type']): Promise<bigint> {
  const { rows } = await tx.execute<{ total: string }>(sql`
    select coalesce(sum(p.subtotal_cents + p.withheld_cents), 0) as total from receivable_payments p join receivables r on r.id = p.receivable_id
    where r.project_id = ${projectId} and p.cancelled_at is null and ${source ? sql`r.source_type = ${source}` : sql`r.source_type in ('advance', 'estimate')`}`);
  return BigInt(rows[0]!.total);
}
/** The tax withheld in the same accounts, which is not money that came in. */
export async function withheldOf(tx: Transaction, projectId: string, source?: Receivable['source_type']): Promise<number> {
  const { rows } = await tx.execute<{ total: number }>(sql`
    select coalesce(sum(withheld_cents), 0)::float8 as total from receivables where project_id = ${projectId} and ${source ? sql`source_type = ${source}` : sql`source_type in ('advance', 'estimate')`}`);
  return rows[0]!.total;
}
/** Whether the project still has something to collect of this kind. */
export const hasOpenAccount = async (tx: Transaction, projectId: string, source: Receivable['source_type']): Promise<boolean> =>
  (await tx.execute(sql`select 1 from receivables where project_id = ${projectId} and source_type = ${source} and status in ('open', 'partial') limit 1`)).rowCount === 1;
/** An estimate that is not approved yet. A rejected one can be corrected and approved later. */
export const waitsForApproval = async (tx: Transaction, projectId: string): Promise<boolean> =>
  (await tx.execute(sql`select 1 from estimates where project_id = ${projectId} and status in ('draft', 'sent', 'rejected') limit 1`)).rowCount === 1;
/** Whether what was sent to the client already took more advance than what would be left without this account. */
export async function isAdvanceTaken(tx: Transaction, projectId: string, accountId: string): Promise<boolean> {
  const { rows } = await tx.execute<{ taken: boolean }>(sql`
    select (select coalesce(sum(amortization_cents), 0) from estimates where project_id = ${projectId} and status in ('sent', 'approved', 'paid'))
      > (select coalesce(sum(subtotal_cents), 0) from receivables where project_id = ${projectId} and source_type = 'advance' and status <> 'cancelled' and id <> ${accountId}) as taken`);
  return rows[0]!.taken;
}
export const collectedAdvance = (tx: Transaction, projectId: string) => collectedOf(tx, projectId, 'advance');

/** What the client owes for an estimate that was approved. Its unique source prevents charging it twice. */
export async function addEstimateAccount(tx: Transaction, { organizationId, userId }: { organizationId: string; userId: string }, estimateId: string): Promise<string> {
  const { rows } = await tx.execute<{ id: string }>(sql`
    insert into receivables (id, organization_id, created_by, client_id, debtor_name, project_id, source_type, source_id, description, due_date, subtotal_cents, tax_cents, total_cents)
    select gen_random_uuid(), ${organizationId}, ${userId}, c.id, c.name, p.id, 'estimate', e.id, 'Estimación ' || e.folio || ' de ' || p.name, e.due_date, e.subtotal_cents - e.amortization_cents, e.tax_cents, e.total_cents
    from estimates e join projects p on p.id = e.project_id join clients c on c.id = p.client_id where e.id = ${estimateId} returning id`);
  return rows[0]!.id;
}

/** Answers whether it could: an account with payments stays. */
export async function cancelEstimateAccount(tx: Transaction, estimateId: string): Promise<boolean> {
  return (await tx.execute(sql`update receivables set status = 'cancelled' where source_type = 'estimate' and source_id = ${estimateId} and paid_cents = 0`)).rowCount === 1;
}

export const receivableViews = ['pending', 'overdue', 'upcoming', 'paid', 'cancelled', 'all'] as const;
export type AccountFilter = { projectIds?: string[] | undefined; project_id?: string | undefined; view: (typeof receivableViews)[number]; q: string };
export type ListedAccount = Receivable & { project_name: string | null; /** Only of what is still owed: late, within seven days, or later. */ due: 'overdue' | 'soon' | 'later' | null };
const reached = ({ projectIds, project_id }: Pick<AccountFilter, 'projectIds' | 'project_id'>) => sql`${projectIds ? sql`project_id = any(${sql.param(projectIds)}::uuid[])` : sql`true`} ${project_id ? sql`and project_id = ${project_id}` : sql``}`;
const isOwed = sql`status in ('open', 'partial')`;
const isSoon = (today: string) => sql`due_date between ${today}::date and ${today}::date + 7`;

/** The first to be due goes first. */
export async function listReceivables(tx: Transaction, { after, limit }: Page, filter: AccountFilter, today: string): Promise<ListedAccount[]> {
  const views = { pending: isOwed, overdue: sql`${isOwed} and due_date < ${today}`, upcoming: sql`${isOwed} and due_date >= ${today}`, paid: sql`status = 'paid'`, cancelled: sql`status = 'cancelled'`, all: sql`true` };
  const project = sql`(select p.name from projects p where p.id = receivables.project_id)`;
  const found = [sql`description`, sql`debtor_name`, project].map((column) => sql`position(${plain(sql`${filter.q}::text`)} in ${plain(sql`coalesce(${column}, '')`)}) > 0`);
  const { rows } = await tx.execute<ListedAccount>(sql`
    select ${columns}, ${project} as project_name, case when not (${isOwed}) then null when due_date < ${today} then 'overdue' when ${isSoon(today)} then 'soon' else 'later' end as due
    from receivables where ${reached(filter)} and ${views[filter.view]} ${filter.q ? sql`and (${sql.join(found, sql` or `)})` : sql``}
      ${after ? sql`and (receivables.due_date::text, id) > (${after[0]}, ${after[1]}::uuid)` : sql``}
    order by receivables.due_date, id limit ${limit + 1}`);
  return rows;
}

export type AccountTotals = Record<'pending' | 'overdue' | 'soon', { count: number; cents: number }>;
/** What is owed today, of one project or of all. The view and the search do not change it. */
export async function totalReceivables(tx: Transaction, reach: Pick<AccountFilter, 'projectIds' | 'project_id'>, today: string): Promise<AccountTotals> {
  const total = (condition: ReturnType<typeof sql>) => sql`json_build_object('count', count(*) filter (where ${condition}), 'cents', coalesce(sum(total_cents - paid_cents) filter (where ${condition}), 0))`;
  const { rows } = await tx.execute<AccountTotals>(sql`
    select ${total(sql`true`)} as pending, ${total(sql`due_date < ${today}`)} as overdue, ${total(isSoon(today))} as soon from receivables where ${isOwed} and ${reached(reach)}`);
  return rows[0]!;
}

/** `transaction_id` is its income, where its receipts are. */
export type Payment = PaymentFields & { id: string; version: number; transaction_id: string; cancelled_at: string | null; cancel_reason: string | null };
/** The newest first, also the cancelled ones. */
export async function paymentsOf(tx: Transaction, receivableId: string): Promise<Payment[]> {
  const { rows } = await tx.execute<Payment>(sql`
    select ${collections.columns}, to_char(cancelled_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as cancelled_at, cancel_reason,
      (select t.id from transactions t where t.source_type = 'receivable_payment' and t.source_id = receivable_payments.id) as transaction_id
    from receivable_payments where receivable_id = ${receivableId} order by receivable_payments.paid_on desc, created_at desc`);
  return rows;
}

export async function cancelAccount(tx: Transaction, id: string): Promise<void> {
  await tx.execute(sql`update receivables set status = 'cancelled' where id = ${id}`);
}

/** The payment and its income stay, each one with the reason. The balance is worked out apart. */
export async function cancelPayment(tx: Transaction, userId: string, id: string, reason: string): Promise<void> {
  await tx.execute(sql`update receivable_payments set cancelled_at = now(), cancel_reason = ${reason} where id = ${id}`);
  await tx.execute(sql`update transactions set status = 'cancelled', decision_reason = ${reason}, decided_by = ${userId}, decided_at = now() where source_type = 'receivable_payment' and source_id = ${id}`);
}

/** Its folio is the one of the estimate or, if there is none, the one of its income. */
export type PrintedPayment = { receivable_id: string; folio: string; description: string; debtor_name: string; paid_on: string; amount_cents: number; withheld_cents: number; payment_method: string; is_cancelled: boolean; company: Letterhead };
export async function findPrintedPayment(tx: Transaction, id: string): Promise<PrintedPayment | undefined> {
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id)) return undefined;
  const { rows } = await tx.execute<PrintedPayment>(sql`
    select r.id as receivable_id, coalesce(e.folio, t.folio) as folio, r.description, r.debtor_name, m.paid_on::text as paid_on, m.amount_cents::float8 as amount_cents, m.withheld_cents::float8 as withheld_cents, m.payment_method, m.cancelled_at is not null as is_cancelled, ${letterhead} as company
    from receivable_payments m join receivables r on r.id = m.receivable_id join organizations o on o.id = m.organization_id
      join transactions t on t.source_type = 'receivable_payment' and t.source_id = m.id left join estimates e on r.source_type = 'estimate' and e.id = r.source_id
    where m.id = ${id}`);
  return rows[0];
}

/** Whom to remind of an account, if it is of a client. */
export async function contactOf(tx: Transaction, id: string): Promise<{ folio: string | null; contact_name: string | null; phone: string | null }> {
  const { rows } = await tx.execute<{ folio: string | null; contact_name: string | null; phone: string | null }>(sql`
    select e.folio, c.contact_name, c.phone from receivables r left join clients c on c.id = r.client_id left join estimates e on r.source_type = 'estimate' and e.id = r.source_id where r.id = ${id}`);
  return rows[0]!;
}

/** The reason only stays in the activity, which nobody edits. */
export const wasCancelledBy = async (tx: Transaction, id: string, userId: string, reason: string, entityType: 'receivable' | 'payable' = 'receivable'): Promise<boolean> =>
  (await tx.execute(sql`select 1 from audit_log where entity_type = ${entityType} and entity_id = ${id} and created_by = ${userId} and changes->'status'->>'to' = 'cancelled' and changes->'reason'->>'to' = ${reason} limit 1`)).rowCount === 1;
