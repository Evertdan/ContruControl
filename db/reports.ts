import { sql } from 'drizzle-orm';
import type { Letterhead } from '@/lib/server/pdf';
import { committed, isCommitted } from './orders';
import { letterhead } from './quotes';
import type { Transaction } from './tenant';

/** `projectIds` limits it to those projects, and `project_id`, to one of them. */
export type Reach = { projectIds?: string[] | undefined; project_id?: string | undefined };
const within = ({ projectIds, project_id }: Reach, column = sql`project_id`) => sql`${projectIds ? sql`and ${column} = any(${sql.param(projectIds)}::uuid[])` : sql``} ${project_id ? sql`and ${column} = ${project_id}` : sql``}`;

export type CategoryFlow = { type: 'income' | 'expense'; category: string; total_cents: number };
/** What came in and out between two days, both included, by category and with VAT. The largest first. */
export async function flowByCategory(tx: Transaction, from: string, to: string, reach: Reach): Promise<CategoryFlow[]> {
  const { rows } = await tx.execute<CategoryFlow>(sql`
    select type, category, sum(total_cents)::float8 as total_cents from transactions
    where status = 'approved' and occurred_on between ${from} and ${to} ${within(reach)} group by type, category order by type, total_cents desc, category`);
  return rows;
}

export type ProjectResult = { id: string; name: string; contract_cents: number; budget_cents: number; spent_cents: number; committed_cents: number };
/** The contract and the costs of each active project, or of all with `anyStatus`, without VAT and until today: a result has no period. */
export async function projectResults(tx: Transaction, reach: Reach, anyStatus = false): Promise<ProjectResult[]> {
  const { rows } = await tx.execute<ProjectResult>(sql`
    select p.id, p.name, p.contract_cents::float8 as contract_cents,
      ((select coalesce(sum(total_cost_cents), 0) from budget_items where project_id = p.id) + (select coalesce(sum(adjustment_cents), 0) from budget_categories where project_id = p.id))::float8 as budget_cents,
      (select coalesce(sum(amount_cents), 0) from cost_entries where project_id = p.id)::float8 as spent_cents,
      (select coalesce(sum(${committed}), 0) from purchase_order_items i join purchase_orders o on o.id = i.order_id
        where o.project_id = p.id and ${isCommitted})::float8 as committed_cents
    from projects p where ${anyStatus ? sql`true` : sql`p.status = 'active'`} ${within(reach, sql`p.id`)} order by p.name, p.id`);
  return rows;
}

/** What came in from each client: paid in an account of theirs, or recorded directly in one of their projects. */
const clientIncome = sql`
  select t.id, t.occurred_on, t.description, t.total_cents, coalesce(m.withheld_cents, 0) as withheld_cents, t.project_id, case when r.id is null then p.client_id else r.client_id end as client_id, coalesce(p.status = 'cancelled', false) as is_cancelled
  from transactions t left join projects p on p.id = t.project_id
    left join receivable_payments m on t.source_type = 'receivable_payment' and m.id = t.source_id left join receivables r on r.id = m.receivable_id
  where t.type = 'income' and t.status = 'approved'`;

export type ClientBalance = { id: string; name: string; projects: number; contract_cents: number; collected_cents: number; /** Tax that they kept: neither collected nor owed. */ withheld_cents: number; pending_cents: number };
/** What each client agreed, paid and still has to pay, with VAT. A cancelled project counts neither as agreed nor as paid. The accounts without a project count too, but only for who sees the whole company. */
export async function clientBalances(tx: Transaction, reach: Reach): Promise<ClientBalance[]> {
  const mine = within(reach);
  const { rows } = await tx.execute<ClientBalance>(sql`
    with agreed as (select client_id, count(*)::int as projects, sum(contract_cents + round(contract_cents * tax_rate)) as contract from projects where status <> 'cancelled' ${within(reach, sql`id`)} group by client_id),
      income as (select client_id, sum(total_cents) as collected, sum(withheld_cents) as withheld from (${clientIncome}) one where client_id is not null and not is_cancelled ${mine} group by client_id),
      owed as (select client_id, sum(total_cents - paid_cents) as pending from receivables where status in ('open', 'partial') and client_id is not null ${mine} group by client_id)
    select c.id, c.name, coalesce(a.projects, 0) as projects, coalesce(a.contract, 0)::float8 as contract_cents, coalesce(i.collected, 0)::float8 as collected_cents, coalesce(i.withheld, 0)::float8 as withheld_cents, coalesce(o.pending, 0)::float8 as pending_cents
    from clients c left join agreed a on a.client_id = c.id left join income i on i.client_id = c.id left join owed o on o.client_id = c.id
    where a.client_id is not null or i.client_id is not null or o.client_id is not null order by c.name, c.id`);
  return rows;
}

/** The company as its documents show it, with its date of today. */
export async function reportCompany(tx: Transaction, organizationId: string): Promise<{ company: Letterhead; today: string }> {
  const { rows } = await tx.execute<{ company: Letterhead; today: string }>(sql`select ${letterhead} as company, (now() at time zone o.timezone)::date::text as today from organizations o where o.id = ${organizationId}`);
  return rows[0]!;
}

export type PrintedProject = { name: string; contract_cents: number; collected_cents: number; withheld_cents: number };
/** The projects of a client that were not cancelled, or the one asked for, with VAT. */
export async function printedProjects(tx: Transaction, clientId: string, reach: Reach): Promise<PrintedProject[]> {
  const { rows } = await tx.execute<PrintedProject>(sql`
    select p.name, (p.contract_cents + round(p.contract_cents * p.tax_rate))::float8 as contract_cents,
      (select coalesce(sum(i.total_cents), 0) from (${clientIncome}) i where i.project_id = p.id and i.client_id = p.client_id)::float8 as collected_cents,
      (select coalesce(sum(i.withheld_cents), 0) from (${clientIncome}) i where i.project_id = p.id and i.client_id = p.client_id)::float8 as withheld_cents
    from projects p where p.client_id = ${clientId} ${reach.project_id ? sql`` : sql`and p.status <> 'cancelled'`} ${within(reach, sql`p.id`)} order by p.start_date, p.name, p.id`);
  return rows;
}

export type PrintedIncome = { occurred_on: string; description: string; total_cents: number };
/** Whether a client has projects or accounts that this person does not see. */
export async function hasMore(tx: Transaction, clientId: string, reach: Reach): Promise<boolean> {
  if (!reach.projectIds) return false;
  const mine = sql`any(${sql.param(reach.projectIds)}::uuid[])`;
  return (await tx.execute(sql`select 1 from projects where client_id = ${clientId} and status <> 'cancelled' and id <> all(${sql.param(reach.projectIds)}::uuid[])
    union all select 1 from receivables where client_id = ${clientId} and status in ('open', 'partial') and (project_id is null or not project_id = ${mine}) limit 1`)).rows.length > 0;
}

/** What a client paid, the oldest first. */
export async function incomeOfClient(tx: Transaction, clientId: string, reach: Reach): Promise<PrintedIncome[]> {
  const { rows } = await tx.execute<PrintedIncome>(sql`select occurred_on::text as occurred_on, description || case when is_cancelled then ' · obra cancelada' else '' end as description, total_cents::float8 as total_cents from (${clientIncome}) one where client_id = ${clientId} ${within(reach)} order by one.occurred_on, id`);
  return rows;
}

/** How each part of the budget goes, by the estimates that the client approved. */
export async function categoryStates(tx: Transaction, projectId: string): Promise<{ name: string; state: 'done' | 'started' | 'waiting' }[]> {
  const { rows } = await tx.execute<{ name: string; state: 'done' | 'started' | 'waiting' }>(sql`
    select c.name, case when bool_and(d.quantity >= b.quantity) then 'done' when bool_or(d.quantity > 0) then 'started' else 'waiting' end as state
    from budget_categories c left join budget_items b on b.budget_category_id = c.id
      left join lateral (select coalesce(sum(i.quantity), 0) as quantity from estimate_items i join estimates e on e.id = i.estimate_id where i.budget_item_id = b.id and e.status in ('approved', 'paid')) d on b.id is not null
    where c.project_id = ${projectId} group by c.id, c.name, c.created_at order by c.created_at, c.name`);
  return rows;
}
