import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import type { Transaction } from './tenant';

type Owner = { organizationId: string; userId: string; projectId: string };
export type ProjectFields = {
  client_id: string; quote_id: string | null; name: string; location: string; contract_cents: number; rounding_cents: number; tax_rate: string; advance_rate: string;
  start_date: string; execution_days: number; payment_terms: string | null;
};
export type Project = ProjectFields & { id: string; version: number; status: string };
export type BudgetItem = {
  category: string; name: string; unit: string; quantity: string; unit_cost_cents: number; unit_price_cents: number; total_cost_cents: number; total_price_cents: number;
};

export async function findProjectOfQuote(tx: Transaction, quoteId: string): Promise<Project | undefined> {
  const { rows } = await tx.execute<Project>(sql`
    select id, version, status, client_id, quote_id, name, location, contract_cents::float8 as contract_cents, rounding_cents::float8 as rounding_cents, trim_scale(tax_rate)::text as tax_rate,
      trim_scale(advance_rate)::text as advance_rate, start_date::text as start_date, execution_days, payment_terms
    from projects where quote_id = ${quoteId}`);
  return rows[0];
}

const baseOf = ({ organizationId, userId }: Owner, id: string = randomUUID()) => sql`${id}, ${organizationId}, ${userId}`;

export async function createProject(tx: Transaction, owner: Owner, project: ProjectFields): Promise<void> {
  await tx.execute(sql`
    insert into projects (id, organization_id, created_by, client_id, quote_id, name, location, contract_cents, rounding_cents, tax_rate, advance_rate, start_date, execution_days, payment_terms)
    values (${baseOf(owner, owner.projectId)}, ${project.client_id}, ${project.quote_id}, ${project.name}, ${project.location}, ${project.contract_cents}, ${project.rounding_cents}, ${project.tax_rate},
      ${project.advance_rate}, ${project.start_date}, ${project.execution_days}, ${project.payment_terms})`);
}

/** How many of these people can still work in the company. */
export async function knownMembers(tx: Transaction, ids: string[]): Promise<number> {
  const { rows } = await tx.execute<{ known: number }>(sql`select count(*)::int as known from team_members where id in (${sql.join(ids.map((id) => sql`${id}`), sql`, `)}) and status <> 'revoked'`);
  return rows[0]!.known;
}

export async function addMembers(tx: Transaction, owner: Owner, ids: string[]): Promise<void> {
  const rows = ids.map((id) => sql`(${baseOf(owner)}, ${owner.projectId}, ${id})`);
  await tx.execute(sql`insert into project_members (id, organization_id, created_by, project_id, team_member_id) values ${sql.join(rows, sql`, `)}`);
}

/** Groups the items by category, in the order in which each one first appears. */
export async function addBudget(tx: Transaction, owner: Owner, items: BudgetItem[]): Promise<void> {
  if (items.length === 0) return;
  const categories = new Map([...new Set(items.map((item) => item.category))].map((name) => [name, randomUUID()]));
  const groups = [...categories].map(([name, id], position) => sql`(${baseOf(owner, id)}, ${owner.projectId}, ${name}, ${position}::int)`);
  await tx.execute(sql`insert into budget_categories (id, organization_id, created_by, project_id, name, position) values ${sql.join(groups, sql`, `)}`);
  const rows = items.map((item, position) => sql`(${baseOf(owner)}, ${owner.projectId}, ${categories.get(item.category)!}, ${item.name}, ${item.unit}, ${item.quantity}::numeric,
    ${item.unit_cost_cents}::bigint, ${item.unit_price_cents}::bigint, ${item.total_cost_cents}::bigint, ${item.total_price_cents}::bigint, ${position}::int)`);
  await tx.execute(sql`
    insert into budget_items (id, organization_id, created_by, project_id, budget_category_id, name, unit, quantity, unit_cost_cents, unit_price_cents, total_cost_cents, total_price_cents, position)
    values ${sql.join(rows, sql`, `)}`);
}

type Advance = { client_id: string; debtor_name: string; description: string; due_date: string; subtotal_cents: number; tax_cents: number };
/** What the client pays before the work starts. A project can have several, so it has no source. */
export async function addAdvance(tx: Transaction, owner: Owner, advance: Advance): Promise<string> {
  const id = randomUUID();
  await tx.execute(sql`
    insert into receivables (id, organization_id, created_by, client_id, debtor_name, project_id, source_type, description, due_date, subtotal_cents, tax_cents, total_cents)
    values (${baseOf(owner, id)}, ${advance.client_id}, ${advance.debtor_name}, ${owner.projectId}, 'advance', ${advance.description}, ${advance.due_date}, ${advance.subtotal_cents}, ${advance.tax_cents}, ${advance.subtotal_cents + advance.tax_cents})`);
  return id;
}
