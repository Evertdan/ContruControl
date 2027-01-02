import { type SQL, sql } from 'drizzle-orm';
import { costOf } from '@/core/shared/cost-vat';
import { isDay } from '@/core/shared/dates';
import { AppError } from '@/core/shared/errors';
import type { TaxKind } from '@/core/shared/tax-kind';
import type { Page } from '@/lib/server/page';
import { plain } from './clients';
import type { Kind, Saved } from './records';
import type { Transaction } from './tenant';

export type Status = 'pending' | 'approved' | 'rejected' | 'cancelled';
export type MovementType = 'expense' | 'income';
export type ExpenseFields = {
  type: MovementType; folio: string; project_id: string | null; budget_category_id: string | null; category: string; description: string; occurred_on: string;
  subtotal_cents: number; tax_cents: number; total_cents: number; payment_method: string; has_invoice: boolean; status: Status; required_approver: 'manager' | 'admin' | null; decision_reason: string | null; decided_by: string | null;
};
export type Expense = Omit<Saved<ExpenseFields>, 'archived_at'> & { created_by: string; source_type: string; replaces_id: string | null };

export const expenses: Kind<ExpenseFields> = {
  table: 'transactions',
  entityType: 'expense',
  action: 'expense.create',
  fields: ['type', 'folio', 'project_id', 'budget_category_id', 'category', 'description', 'occurred_on', 'subtotal_cents', 'tax_cents', 'total_cents', 'payment_method', 'has_invoice', 'status', 'required_approver', 'decision_reason', 'decided_by'],
  columns: sql`id, version, created_by, type, folio, project_id, budget_category_id, category, description, occurred_on::text as occurred_on, subtotal_cents::float8 as subtotal_cents,
    tax_cents::float8 as tax_cents, total_cents::float8 as total_cents, payment_method, has_invoice, status, required_approver, decision_reason, decided_by, source_type, replaces_id`,
  messages: { missing: 'No encontramos este gasto.', duplicate: 'Ese gasto ya existe con otros datos.', changed: 'Alguien cambió este gasto. Revisa los datos actuales.' },
};

/** The ones that a person captures and corrects by themselves. The rest follow the payment that they come from. */
export const ownSources = ['direct', 'equipment_event'];

export const incomes: Kind<ExpenseFields> = {
  ...expenses,
  entityType: 'income',
  action: 'income.create',
  messages: { missing: 'No encontramos este ingreso.', duplicate: 'Ese ingreso ya existe con otros datos.', changed: 'Alguien cambió este ingreso. Revisa los datos actuales.' },
};

/** The day on which the server saved it, in the zone of the company. The clock of a phone is not trusted. */
const capturedOn = (at: SQL, organizationId: SQL) => sql`(${at} at time zone (select timezone from organizations where id = ${organizationId}))::date`;

type Spending = { organizationId: string; userId: string; projectId: string | null; day: string; except?: string };
/**
 * What this person already spent in the same project on that date, or captured on the same day as the one that is
 * decided: today or, in a correction, when `except` was captured. Without it nor what was refused. The index by author bounds it.
 */
export async function spentOn(tx: Transaction, { organizationId, userId, projectId, day, except }: Spending): Promise<number> {
  const decided = except ? sql`(select created_at from transactions where id = ${except})` : sql`now()`;
  const { rows } = await tx.execute<{ total: number }>(sql`
    select coalesce(sum(total_cents), 0)::float8 as total from transactions
    where organization_id = ${organizationId} and type = 'expense' and source_type = any(${sql.param(ownSources)}) and created_by = ${userId} and project_id is not distinct from ${projectId}::uuid and status in ('pending', 'approved')
      and (occurred_on = ${day} or ${capturedOn(sql`created_at`, sql`${organizationId}::uuid`)} = (select ${capturedOn(decided, sql`${organizationId}::uuid`)})) ${except ? sql`and id <> ${except}` : sql``}`);
  return rows[0]!.total;
}

/** The day on which each one was captured, by its id. */
export async function captureDays(tx: Transaction, ids: string[]): Promise<Map<string, string>> {
  const { rows } = await tx.execute<{ id: string; day: string }>(sql`
    select t.id, (t.created_at at time zone o.timezone)::date::text as day from transactions t join organizations o on o.id = t.organization_id where t.id = any(${sql.param(ids)}::uuid[])`);
  return new Map(rows.map(({ id, day }) => [id, day]));
}

/** Today for the company and, for a project that is stopped, the day it stopped. */
export async function companyDays(tx: Transaction, organizationId: string, stoppedAt: Date | null): Promise<{ today: string; stopped: string | null }> {
  const { rows } = await tx.execute<{ today: string; stopped: string | null }>(sql`
    select (now() at time zone timezone)::date::text as today, (${stoppedAt}::timestamptz at time zone timezone)::date::text as stopped from organizations where id = ${organizationId}`);
  return rows[0]!;
}

/** Whether an expense is fuel: its category says it, or it is a load of a machine or a copy that corrects one. A copy only knows what it replaces. */
export const isFuel = (id: SQL) => sql`(exists (select 1 from transactions where id = ${id} and category = 'fuel') or exists (
  with recursive origin as (
    select id, replaces_id, source_type, source_id from transactions where id = ${id}
    union all select o.id, o.replaces_id, o.source_type, o.source_id from transactions o join origin on o.id = origin.replaces_id)
  select 1 from origin join equipment_events e on e.id = origin.source_id where origin.source_type = 'equipment_event' and e.type = 'fuel'))`;
export async function isFuelExpense(tx: Transaction, id: string): Promise<boolean> {
  const { rows } = await tx.execute<{ is_fuel: boolean }>(sql`select ${isFuel(sql`${id}::uuid`)} as is_fuel`);
  return rows[0]!.is_fuel;
}

export type Owner = { organizationId: string; userId: string };
/** Charges an approved expense to its project, with the VAT that is not recovered. The unique source prevents charging it twice. */
export async function chargeProject(tx: Transaction, { organizationId, userId }: Owner, expense: { id: string } & ExpenseFields, of: { tax_kind: TaxKind; is_fuel: boolean }): Promise<void> {
  await tx.execute(sql`
    insert into cost_entries (id, organization_id, created_by, project_id, budget_category_id, category, occurred_on, amount_cents, source_type, source_id)
    values (${crypto.randomUUID()}, ${organizationId}, ${userId}, ${expense.project_id}, ${expense.budget_category_id}, ${expense.category}, ${expense.occurred_on}, ${costOf({ ...expense, ...of })}, 'transaction', ${expense.id})`);
}

export async function saveExpenseDecision(tx: Transaction, id: string, { status, reason, userId }: { status: 'approved' | 'rejected'; reason: string | null; userId: string }): Promise<void> {
  await tx.execute(sql`update transactions set status = ${status}, decision_reason = ${reason}, decided_by = ${userId}, decided_at = now() where id = ${id}`);
}

/** Returns to the project what a movement charged. The entries stay: a reversal compensates each one. */
export async function returnCost(tx: Transaction, { organizationId, userId }: Owner, id: string): Promise<void> {
  await tx.execute(sql`
    insert into cost_entries (id, organization_id, created_by, project_id, budget_category_id, category, occurred_on, amount_cents, source_type, source_id)
    select gen_random_uuid(), ${organizationId}, ${userId}, project_id, budget_category_id, category, occurred_on, -amount_cents, 'reversal', source_id
    from cost_entries where source_type = 'transaction' and source_id = ${id}`);
}

/** Cancels an approved expense and returns its cost to the project. */
export async function cancelExpense(tx: Transaction, { organizationId, userId }: Owner, id: string, reason: string): Promise<void> {
  await tx.execute(sql`update transactions set status = 'cancelled', decision_reason = ${reason}, decided_by = ${userId}, decided_at = now() where id = ${id}`);
  await returnCost(tx, { organizationId, userId }, id);
}

/** The copy that replaced an expense, if someone already asked for its correction. */
export async function replacementOf(tx: Transaction, id: string): Promise<string | undefined> {
  const { rows } = await tx.execute<{ id: string }>(sql`select id from transactions where replaces_id = ${id}`);
  return rows[0]?.id;
}

/** A rejected copy, of the same author, moment of capture and receipts. Answers its id. */
export async function copyToCorrect(tx: Transaction, { organizationId, userId }: Owner, id: string, folio: string, reason: string): Promise<string> {
  const copy = crypto.randomUUID();
  await tx.execute(sql`
    insert into transactions (id, organization_id, created_by, created_at, folio, project_id, budget_category_id, supplier_id, replaces_id, type, category, description, occurred_on,
      subtotal_cents, tax_cents, total_cents, payment_method, has_invoice, status, decided_by, decided_at, decision_reason)
    select ${copy}, organization_id, created_by, created_at, ${folio}, project_id, budget_category_id, supplier_id, id, type, category, description, occurred_on,
      subtotal_cents, tax_cents, total_cents, payment_method, has_invoice, 'rejected', ${userId}, now(), ${reason} from transactions where id = ${id}`);
  await tx.execute(sql`
    insert into file_links (id, organization_id, created_by, file_id, entity_type, entity_id, position)
    select gen_random_uuid(), ${organizationId}, created_by, file_id, entity_type, ${copy}, position from file_links where entity_type = 'transaction' and entity_id = ${id}`);
  return copy;
}

/** `projectIds` limits the list to those projects; `userId`, to what that person captured. */
export type ExpenseFilter = { projectIds?: string[]; userId?: string; project_id?: string };
export type MovementFilter = ExpenseFilter & { types: MovementType[]; status?: Status; category?: string; budget_category_id?: string; from?: string; to?: string; min_cents?: number; max_cents?: number; q?: string };

const within = ({ projectIds, userId, project_id }: ExpenseFilter, types: MovementType[] = ['expense']) => sql`type = any(${sql.param(types)}::text[])
  ${projectIds ? sql`and (project_id = any(${sql.param(projectIds)}::uuid[]) ${userId ? sql`or project_id is null` : sql``})` : sql``}
  ${userId ? sql`and created_by = ${userId}` : sql``} ${project_id ? sql`and project_id = ${project_id}` : sql``}`;

export async function expensesOfOthers(tx: Transaction, ids: string[], userId: string): Promise<string[]> {
  if (ids.length === 0) return [];
  const { rows } = await tx.execute<{ id: string }>(sql`select id from transactions where id = any(${sql.param(ids)}::uuid[]) and created_by <> ${userId}`);
  return rows.map(({ id }) => id);
}

/** The next ids of the ones that changed lately, for the phone. */
export async function expensesAfter(tx: Transaction, after: string, limit: number, days: number, filter: ExpenseFilter): Promise<string[]> {
  const { rows } = await tx.execute<{ id: string }>(sql`
    select id from transactions where ${within(filter)} and id > ${after}::uuid and updated_at > now() - ${days}::int * interval '1 day' order by id limit ${limit}`);
  return rows.map(({ id }) => id);
}

export type ListedMovement = Expense & { project_name: string | null };
/** The latest date first. `q` looks in the description and the folio. */
export async function listMovements(tx: Transaction, { after, limit }: Page, filter: MovementFilter): Promise<ListedMovement[]> {
  if (after && !isDay(after[0])) throw new AppError('VALIDATION_FAILED', 'No pudimos leer esta lista. Vuelve a abrirla.');
  const { rows } = await tx.execute<ListedMovement>(sql`
    select ${expenses.columns}, (select p.name from projects p where p.id = transactions.project_id) as project_name from transactions
    where ${within(filter, filter.types)}
      ${filter.q ? sql`and (position(${plain(sql`${filter.q}::text`)} in ${plain(sql`description`)}) > 0 or position(${plain(sql`${filter.q}::text`)} in ${plain(sql`coalesce(folio, '')`)}) > 0)` : sql``}
      ${filter.status ? sql`and status = ${filter.status}` : sql``} ${filter.category ? sql`and category = ${filter.category}` : sql``}
      ${filter.budget_category_id ? sql`and budget_category_id = ${filter.budget_category_id}` : sql``}
      ${filter.from ? sql`and transactions.occurred_on >= ${filter.from}` : sql``} ${filter.to ? sql`and transactions.occurred_on <= ${filter.to}` : sql``}
      ${filter.min_cents === undefined ? sql`` : sql`and transactions.total_cents >= ${filter.min_cents}`} ${filter.max_cents === undefined ? sql`` : sql`and transactions.total_cents <= ${filter.max_cents}`}
      ${after ? sql`and (transactions.occurred_on, id) < (${after[0]}::date, ${after[1]}::uuid)` : sql``}
    order by transactions.occurred_on desc, id desc limit ${limit + 1}`);
  return rows;
}

export type MovementNames = Record<'project' | 'supplier' | 'author' | 'decider', string | null>;
/** The names of what a movement mentions. Whoever left the company keeps their name. */
export async function movementNames(tx: Transaction, id: string): Promise<MovementNames> {
  const nameOf = (user: 'created_by' | 'decided_by') => sql`(select coalesce(s.name, m.name, m.email) from team_members m left join user_settings s on s.user_id = m.user_id where m.user_id = ${sql.raw(`t.${user}`)} limit 1)`;
  const { rows } = await tx.execute<MovementNames>(sql`
    select p.name as project, c.name as supplier, ${nameOf('created_by')} as author, ${nameOf('decided_by')} as decider
    from transactions t left join projects p on p.id = t.project_id left join suppliers c on c.id = t.supplier_id where t.id = ${id}`);
  return rows[0]!;
}
