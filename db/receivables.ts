import { sql } from 'drizzle-orm';
import type { Kind } from './records';
import type { Transaction } from './tenant';

export type ReceivableStatus = 'open' | 'partial' | 'paid' | 'cancelled';
/** What somebody owes to the company. What is overdue is not a status: the date says it. */
export type Receivable = {
  id: string; version: number; client_id: string | null; debtor_name: string; project_id: string | null; source_type: 'advance' | 'estimate' | 'asset_rental' | 'other'; description: string; due_date: string;
  subtotal_cents: number; tax_cents: number; total_cents: number; paid_cents: number; pending_cents: number; status: ReceivableStatus;
};
export type PaymentFields = { receivable_id: string; paid_on: string; amount_cents: number; subtotal_cents: number; tax_cents: number; payment_method: string };

export const collections: Kind<PaymentFields> = {
  table: 'receivable_payments',
  entityType: 'receivable',
  action: 'income.create',
  fields: ['receivable_id', 'paid_on', 'amount_cents', 'subtotal_cents', 'tax_cents', 'payment_method'],
  columns: sql`id, version, receivable_id, paid_on::text as paid_on, amount_cents::float8 as amount_cents, subtotal_cents::float8 as subtotal_cents, tax_cents::float8 as tax_cents, payment_method`,
  messages: { missing: 'No encontramos este cobro.', duplicate: 'Ese cobro ya existe con otros datos.', changed: 'Alguien cambió este cobro. Revisa los datos actuales.' },
};

/** With `lock`, no other payment changes the balance until the transaction ends. */
export async function findReceivable(tx: Transaction, id: string, lock = false): Promise<Receivable | undefined> {
  const { rows } = await tx.execute<Receivable>(sql`
    select id, version, client_id, debtor_name, project_id, source_type, description, due_date::text as due_date, subtotal_cents::float8 as subtotal_cents, tax_cents::float8 as tax_cents, total_cents::float8 as total_cents,
      paid_cents::float8 as paid_cents, (case when status = 'cancelled' then 0 else total_cents - paid_cents end)::float8 as pending_cents, status
    from receivables where id = ${id} ${lock ? sql`for update` : sql``}`);
  return rows[0];
}

/** The payments that count, each one with its part without VAT. */
export async function activePayments(tx: Transaction, receivableId: string): Promise<{ amount: bigint; subtotal: bigint }[]> {
  const { rows } = await tx.execute<{ amount: string; subtotal: string }>(sql`select amount_cents as amount, subtotal_cents as subtotal from receivable_payments where receivable_id = ${receivableId} and cancelled_at is null`);
  return rows.map(({ amount, subtotal }) => ({ amount: BigInt(amount), subtotal: BigInt(subtotal) }));
}

/** The status is always what the valid payments add up to, also in the estimate that it charges; nobody sets it by hand. */
export async function updateBalance(tx: Transaction, id: string): Promise<void> {
  await tx.execute(sql`
    update receivables r set paid_cents = p.paid, status = case when p.paid = 0 then 'open' when p.paid < r.total_cents then 'partial' else 'paid' end
    from (select coalesce(sum(amount_cents), 0) as paid from receivable_payments where receivable_id = ${id} and cancelled_at is null) p where r.id = ${id}`);
  await tx.execute(sql`
    update estimates e set status = case when r.status = 'paid' then 'paid' else 'approved' end
    from receivables r where r.id = ${id} and r.source_type = 'estimate' and e.id = r.source_id and e.status in ('approved', 'paid') and (r.status = 'paid') <> (e.status = 'paid')`);
}

/** What was collected of a project without VAT, or only of its advances. */
export async function collectedOf(tx: Transaction, projectId: string, source?: Receivable['source_type']): Promise<bigint> {
  const { rows } = await tx.execute<{ total: string }>(sql`
    select coalesce(sum(p.subtotal_cents), 0) as total from receivable_payments p join receivables r on r.id = p.receivable_id
    where r.project_id = ${projectId} and p.cancelled_at is null and ${source ? sql`r.source_type = ${source}` : sql`r.source_type in ('advance', 'estimate')`}`);
  return BigInt(rows[0]!.total);
}
/** Whether the project still has something to collect of this kind. */
export const hasOpenAccount = async (tx: Transaction, projectId: string, source: Receivable['source_type']): Promise<boolean> =>
  (await tx.execute(sql`select 1 from receivables where project_id = ${projectId} and source_type = ${source} and status in ('open', 'partial') limit 1`)).rowCount === 1;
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
