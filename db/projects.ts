import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { AppError } from '@/core/shared/errors';
import type { TaxKind } from '@/core/shared/tax-kind';
import type { Page } from '@/lib/server/page';
import { plain } from './clients';
import { doneOfBudget } from './progress';
import { findRecord, type Kind, type Saved } from './records';
import type { Transaction } from './tenant';

type Owner = { organizationId: string; userId: string; projectId: string };
export type ProjectFields = {
  client_id: string; quote_id: string | null; name: string; location: string; contract_cents: number; rounding_cents: number; tax_kind: TaxKind; tax_rate: string; advance_rate: string;
  start_date: string; execution_days: number; payment_terms: string | null;
};
export type Project = ProjectFields & { id: string; version: number; status: string };
export type BudgetItem = {
  category: string; name: string; unit: string; quantity: string; unit_cost_cents: number; unit_price_cents: number; total_cost_cents: number; total_price_cents: number;
};

export async function findProjectOfQuote(tx: Transaction, quoteId: string): Promise<Project | undefined> {
  const { rows } = await tx.execute<Project>(sql`
    select id, version, status, client_id, quote_id, name, location, contract_cents::float8 as contract_cents, rounding_cents::float8 as rounding_cents, tax_kind, trim_scale(tax_rate)::text as tax_rate,
      trim_scale(advance_rate)::text as advance_rate, start_date::text as start_date, execution_days, payment_terms
    from projects where quote_id = ${quoteId}`);
  return rows[0];
}

const baseOf = ({ organizationId, userId }: Owner, id: string = randomUUID()) => sql`${id}, ${organizationId}, ${userId}`;

export async function createProject(tx: Transaction, owner: Owner, project: ProjectFields): Promise<void> {
  await tx.execute(sql`
    insert into projects (id, organization_id, created_by, client_id, quote_id, name, location, contract_cents, rounding_cents, tax_kind, tax_rate, advance_rate, start_date, execution_days, payment_terms)
    values (${baseOf(owner, owner.projectId)}, ${project.client_id}, ${project.quote_id}, ${project.name}, ${project.location}, ${project.contract_cents}, ${project.rounding_cents}, ${project.tax_kind}, ${project.tax_rate},
      ${project.advance_rate}, ${project.start_date}, ${project.execution_days}, ${project.payment_terms})`);
}

/** How many of these people can still work in the company. They stay locked: whoever takes an access away at once waits, and then passes on this project too. */
export async function knownMembers(tx: Transaction, ids: string[]): Promise<number> {
  const { rows } = await tx.execute(sql`select 1 from team_members where id = any(${sql.param(ids)}::uuid[]) and status <> 'revoked' order by id for update`);
  return rows.length;
}

export async function areInProject(tx: Transaction, projectId: string, ids: string[]): Promise<boolean> {
  const { rows } = await tx.execute<{ found: number }>(sql`select count(*)::int as found from project_members where project_id = ${projectId} and team_member_id = any(${sql.param(ids)}::uuid[]) and removed_at is null`);
  return rows[0]!.found === ids.length;
}

/** Someone who was in the project before comes back. */
export async function addMembers(tx: Transaction, owner: Owner, ids: string[]): Promise<void> {
  const rows = ids.map((id) => sql`(${baseOf(owner)}, ${owner.projectId}, ${id})`);
  await tx.execute(sql`insert into project_members (id, organization_id, created_by, project_id, team_member_id) values ${sql.join(rows, sql`, `)}
    on conflict (project_id, team_member_id) do update set removed_at = null`);
  await touchPeople(tx, ids);
}

/** Counts a new version of the people, by id: an edition of them prepared before does not undo it. */
async function touchPeople(tx: Transaction, ids: string[]): Promise<void> {
  const wanted = sql`${sql.param(ids)}::uuid[]`;
  await tx.execute(sql`select 1 from team_members where id = any(${wanted}) order by id for update`);
  await tx.execute(sql`update team_members set role = role where id = any(${wanted})`);
}

/** Groups the items by category, in the order in which each one first appears. `known` has the ones that the project already has, by name. */
export async function addBudget(tx: Transaction, owner: Owner, items: BudgetItem[], known = new Map<string, string>()): Promise<void> {
  if (items.length === 0) return;
  const added = [...new Set(items.map((item) => item.category))].filter((name) => !known.has(name)).map((name) => [name, randomUUID()] as const);
  const categories = new Map([...known, ...added]);
  const groups = added.map(([name, id], position) => sql`(${baseOf(owner, id)}, ${owner.projectId}, ${name}, ${position}::int)`);
  if (groups.length > 0) await tx.execute(sql`insert into budget_categories (id, organization_id, created_by, project_id, name, position) values ${sql.join(groups, sql`, `)}`);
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

type Details = { name: string; description: string | null; location: string; start_date: string; execution_days: number; payment_terms: string | null };
type Agreed = Details & { client_id: string; contract_cents: number; tax_kind: TaxKind; tax_rate: string; advance_rate: string };
export type SavedProject = Omit<Saved<Agreed>, 'archived_at'> & { quote_id: string | null; client_name: string; rounding_cents: number; status: 'active' | 'suspended' | 'completed' | 'cancelled'; status_reason: string | null; status_changed_at: Date | null };

const base = {
  table: 'projects',
  entityType: 'project' as const,
  columns: sql`id, version, status, status_reason, status_changed_at, client_id, (select c.name from clients c where c.id = projects.client_id) as client_name, quote_id, name, description, location,
    start_date::text as start_date, execution_days, contract_cents::float8 as contract_cents, rounding_cents::float8 as rounding_cents, tax_kind, trim_scale(tax_rate)::text as tax_rate, trim_scale(advance_rate)::text as advance_rate, payment_terms`,
  messages: { missing: 'No encontramos esta obra.', duplicate: 'Esa obra ya existe con otros datos.', changed: 'Alguien cambió esta obra. Revisa los datos actuales.' },
};
const details: (keyof Details)[] = ['name', 'description', 'location', 'start_date', 'execution_days', 'payment_terms'];
/** What is agreed when the project is created. */
export const projects: Kind<Agreed> = { ...base, action: 'project.create', fields: [...details, 'client_id', 'contract_cents', 'tax_kind', 'tax_rate', 'advance_rate'] };
/** What can change later. */
export const projectDetails: Kind<Details> = { ...base, action: 'project.update', fields: details };

/** With `lock`, nobody else can change it until the transaction ends. */
export const findProject = async (tx: Transaction, id: string, lock = false) => (await findRecord(tx, projects, id, lock)) as unknown as SavedProject;

const orders = {
  recent: { key: sql`created_at`, type: sql`timestamptz`, accepts: (place: string) => /^\d{4}-/.test(place) && !Number.isNaN(Date.parse(place)) },
  progress: { key: sql`coalesce(${doneOfBudget(sql`projects.id`)}, 0)`, type: sql`numeric`, accepts: (place: string) => /^\d{1,12}(\.\d{1,6})?$/.test(place) },
  value: { key: sql`contract_cents`, type: sql`bigint`, accepts: (place: string) => /^\d{1,18}$/.test(place) },
};
export type ProjectFilter = { projectIds?: string[]; search: string; status: 'all' | SavedProject['status']; client_id?: string; order: keyof typeof orders };
/** Only these projects, for a role that does not see the rest. */
const among = (ids?: string[]) => (ids ? sql`id = any(${sql.param(ids)}::uuid[])` : sql`true`);

export async function listProjects(tx: Transaction, { after, limit }: Page, filter: ProjectFilter): Promise<(SavedProject & { place: string })[]> {
  const { key, type, accepts } = orders[filter.order];
  // The place says its order: a page of one order is not valid in another.
  const place = after?.[0].slice(filter.order.length + 1) ?? '';
  if (after && !(after[0].startsWith(`${filter.order}:`) && accepts(place))) throw new AppError('VALIDATION_FAILED', 'No pudimos leer esta lista. Vuelve a abrirla.');
  const finds = (column: ReturnType<typeof sql>) => sql`position(${plain(sql`${filter.search}::text`)} in ${plain(column)}) > 0`;
  const { rows } = await tx.execute<SavedProject & { place: string }>(sql`
    select ${base.columns}, ${`${filter.order}:`}::text || (${key})::text as place from projects
    where ${among(filter.projectIds)}
      ${filter.status === 'all' ? sql`` : sql`and status = ${filter.status}`}
      ${filter.client_id ? sql`and client_id = ${filter.client_id}` : sql``}
      ${filter.search ? sql`and (${finds(sql`name`)} or exists (select 1 from clients c where c.id = client_id and ${finds(sql`c.name`)}))` : sql``}
      ${after ? sql`and (${key}, id) < (${place}::${type}, ${after[1]}::uuid)` : sql``}
    order by ${key} desc, id desc limit ${limit + 1}`);
  return rows;
}

/** Whether some of what this client pays is exempt, among these projects. */
export const hasExemptProject = async (tx: Transaction, clientId: string, projectIds?: string[]): Promise<boolean> =>
  (await tx.execute(sql`select 1 from projects where client_id = ${clientId} and tax_kind = 'exempt' and ${among(projectIds)} limit 1`)).rowCount === 1;

/** How many there are in each state, whatever the list is filtered by. */
export async function countProjects(tx: Transaction, projectIds?: string[]): Promise<Record<SavedProject['status'], number>> {
  const { rows } = await tx.execute<{ status: SavedProject['status']; count: number }>(sql`select status, count(*)::int as count from projects where ${among(projectIds)} group by status`);
  return { active: 0, suspended: 0, completed: 0, cancelled: 0, ...Object.fromEntries(rows.map(({ status, count }) => [status, count])) };
}

/** A project that was already stopped keeps the day when it stopped. */
export async function setProjectStatus(tx: Transaction, id: string, status: SavedProject['status'], reason: string): Promise<void> {
  await tx.execute(sql`update projects set status = ${status}, status_reason = ${reason}, status_changed_at = case when 'active' in (status, ${status}) then now() else status_changed_at end where id = ${id}`);
}

export type ProjectPerson = { id: string; name: string | null; role: string; status: 'pending' | 'active' | 'revoked'; assigned: boolean };
/** The team, and whether each one is in the project. Someone whose access ended appears only if still assigned. */
export async function listPeople(tx: Transaction, projectId: string): Promise<ProjectPerson[]> {
  const { rows } = await tx.execute<ProjectPerson>(sql`
    select m.id, m.name, m.role, m.status, p.id is not null as assigned
    from team_members m left join project_members p on p.team_member_id = m.id and p.project_id = ${projectId} and p.removed_at is null
    where m.status <> 'revoked' or p.id is not null order by m.name nulls last, m.id`);
  return rows;
}

export async function removeMembers(tx: Transaction, projectId: string, ids: string[]): Promise<void> {
  await tx.execute(sql`update project_members set removed_at = now() where project_id = ${projectId} and team_member_id = any(${sql.param(ids)}::uuid[]) and removed_at is null`);
  await touchPeople(tx, ids);
}

/** Counts a new version of the project, for what is saved in other tables. */
export async function touchProject(tx: Transaction, id: string): Promise<void> {
  await tx.execute(sql`update projects set name = name where id = ${id}`);
}
