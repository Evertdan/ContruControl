import { sql } from 'drizzle-orm';
import type { Kind, Saved } from './records';
import type { Transaction } from './tenant';

export type Status = 'pending' | 'approved' | 'rejected' | 'cancelled';
export type ExpenseFields = {
  type: 'expense'; folio: string; project_id: string | null; budget_category_id: string | null; category: string; description: string; occurred_on: string;
  subtotal_cents: number; tax_cents: number; total_cents: number; payment_method: string; has_invoice: boolean; status: Status; required_approver: 'manager' | 'admin' | null;
};
export type Expense = Omit<Saved<ExpenseFields>, 'archived_at'> & { created_by: string; decision_reason: string | null };

export const expenses: Kind<ExpenseFields> = {
  table: 'transactions',
  entityType: 'expense',
  action: 'expense.create',
  fields: ['type', 'folio', 'project_id', 'budget_category_id', 'category', 'description', 'occurred_on', 'subtotal_cents', 'tax_cents', 'total_cents', 'payment_method', 'has_invoice', 'status', 'required_approver'],
  columns: sql`id, version, created_by, type, folio, project_id, budget_category_id, category, description, occurred_on::text as occurred_on, subtotal_cents::float8 as subtotal_cents,
    tax_cents::float8 as tax_cents, total_cents::float8 as total_cents, payment_method, has_invoice, status, required_approver, decision_reason`,
  messages: { missing: 'No encontramos este gasto.', duplicate: 'Ese gasto ya existe con otros datos.', changed: 'Alguien cambió este gasto. Revisa los datos actuales.' },
};

/** What this person already spent on that date in the same project, without what was refused. */
export async function spentOn(tx: Transaction, { userId, projectId, day }: { userId: string; projectId: string | null; day: string }): Promise<number> {
  const { rows } = await tx.execute<{ total: number }>(sql`
    select coalesce(sum(total_cents), 0)::float8 as total from transactions
    where type = 'expense' and source_type = 'direct' and created_by = ${userId} and occurred_on = ${day} and project_id is not distinct from ${projectId}::uuid and status in ('pending', 'approved')`);
  return rows[0]!.total;
}

/** Today for the company and, for a project that is stopped, the day it stopped. */
export async function companyDays(tx: Transaction, organizationId: string, stoppedAt: Date | null): Promise<{ today: string; stopped: string | null }> {
  const { rows } = await tx.execute<{ today: string; stopped: string | null }>(sql`
    select (now() at time zone timezone)::date::text as today, (${stoppedAt}::timestamptz at time zone timezone)::date::text as stopped from organizations where id = ${organizationId}`);
  return rows[0]!;
}

type Owner = { organizationId: string; userId: string };
/** Charges an approved expense to its project, without VAT. The unique source prevents charging it twice. */
export async function chargeProject(tx: Transaction, { organizationId, userId }: Owner, expense: { id: string } & ExpenseFields): Promise<void> {
  await tx.execute(sql`
    insert into cost_entries (id, organization_id, created_by, project_id, budget_category_id, category, occurred_on, amount_cents, source_type, source_id)
    values (${crypto.randomUUID()}, ${organizationId}, ${userId}, ${expense.project_id}, ${expense.budget_category_id}, ${expense.category}, ${expense.occurred_on}, ${expense.subtotal_cents}, 'transaction', ${expense.id})`);
}
