import { sql } from 'drizzle-orm';
import { committed, isCommitted } from './orders';
import type { Transaction } from './tenant';

export type ProjectMoney = {
  contract_cents: number; budget_cents: number; spent_cents: number; committed_cents: number;
  cash_in_cents: number; cash_out_cents: number; pending_expenses: { count: number; total_cents: number };
  spent_by_category: { category: string; amount_cents: number }[];
};
/** Costs go without VAT, and what comes in and out, with it. Only what is approved counts; the rest is apart. */
export async function projectMoney(tx: Transaction, projectId: string): Promise<ProjectMoney> {
  const { rows } = await tx.execute<ProjectMoney>(sql`
    with money as (
      select coalesce(sum(total_cents) filter (where type = 'income' and status = 'approved'), 0)::float8 as cash_in_cents,
        coalesce(sum(total_cents) filter (where type = 'expense' and status = 'approved'), 0)::float8 as cash_out_cents,
        json_build_object('count', count(*) filter (where type = 'expense' and status = 'pending'), 'total_cents', coalesce(sum(total_cents) filter (where type = 'expense' and status = 'pending'), 0)) as pending_expenses
      from transactions where project_id = ${projectId}
    ), spent as (select category, sum(amount_cents) as amount from cost_entries where project_id = ${projectId} group by category)
    select p.contract_cents::float8 as contract_cents, money.*,
      ((select coalesce(sum(total_cost_cents), 0) from budget_items where project_id = p.id) + (select coalesce(sum(adjustment_cents), 0) from budget_categories where project_id = p.id))::float8 as budget_cents,
      (select coalesce(sum(amount), 0) from spent)::float8 as spent_cents,
      (select coalesce(sum(${committed}), 0) from purchase_order_items i join purchase_orders o on o.id = i.order_id
        where o.project_id = p.id and ${isCommitted})::float8 as committed_cents,
      (select coalesce(json_agg(json_build_object('category', category, 'amount_cents', amount) order by amount desc, category), '[]') from spent where amount <> 0) as spent_by_category
    from projects p, money where p.id = ${projectId}`);
  return rows[0]!;
}

/** `projectIds` limits it to those projects. */
type Reach = { projectIds?: string[]; project_id?: string };
const within = ({ projectIds, project_id }: Reach) => sql`${projectIds ? sql`and project_id = any(${sql.param(projectIds)}::uuid[])` : sql``} ${project_id ? sql`and project_id = ${project_id}` : sql``}`;

export type Flow = { cash_in_cents: number; cash_in_count: number; cash_out_cents: number; cash_out_count: number };
/** What came in and out between two days, both included. */
export async function flowBetween(tx: Transaction, from: string, to: string, reach: Reach): Promise<Flow> {
  const { rows } = await tx.execute<Flow>(sql`
    select coalesce(sum(total_cents) filter (where type = 'income'), 0)::float8 as cash_in_cents, (count(*) filter (where type = 'income'))::int as cash_in_count,
      coalesce(sum(total_cents) filter (where type = 'expense'), 0)::float8 as cash_out_cents, (count(*) filter (where type = 'expense'))::int as cash_out_count
    from transactions where status = 'approved' and occurred_on between ${from} and ${to} ${within(reach)}`);
  return rows[0]!;
}

export type Owed = { total_cents: number; overdue_cents: number; next_due_date: string | null };
/** What a client is charged apart from the contract, without VAT: it is not in the contract nor in the estimated profit. */
export async function chargedApart(tx: Transaction, projectId: string): Promise<number> {
  const { rows } = await tx.execute<{ cents: number }>(sql`select coalesce(sum(subtotal_cents), 0)::float8 as cents from receivables where project_id = ${projectId} and source_type = 'other' and status <> 'cancelled'`);
  return rows[0]!.cents;
}

/** What is still to be collected or paid today, whatever the period. Without a day, nothing is told apart as overdue. */
export async function owed(tx: Transaction, table: 'receivables' | 'payables', today: string | null, reach: Reach): Promise<Owed> {
  const { rows } = await tx.execute<Owed>(sql`
    select coalesce(sum(total_cents - paid_cents), 0)::float8 as total_cents, coalesce(sum(total_cents - paid_cents) filter (where due_date < ${today}::date), 0)::float8 as overdue_cents,
      (min(due_date) filter (where due_date >= ${today}::date))::text as next_due_date
    from ${sql.identifier(table)} where status in ('open', 'partial') ${within(reach)}`);
  return rows[0]!;
}
