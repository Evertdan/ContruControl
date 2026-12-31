import { sql, type SQL } from 'drizzle-orm';
import { AppError } from '@/core/shared/errors';
import type { Page } from '@/lib/server/page';
import type { Kind, Saved } from './records';
import { collectedOfContract, withheldOfContract } from './progress';
import type { Transaction } from './tenant';

export type ClientFields = Record<'name' | 'contact_name' | 'phone', string> & Record<'email' | 'address' | 'city' | 'rfc' | 'notes', string | null>;
export type Client = Saved<ClientFields>;

const fields = ['name', 'contact_name', 'phone', 'email', 'address', 'city', 'rfc', 'notes'] as const;
export const clients: Kind<ClientFields> = {
  table: 'clients',
  entityType: 'client',
  action: 'client.write',
  fields: [...fields],
  columns: sql.raw(`id, ${fields.join(', ')}, version, archived_at`),
  messages: { missing: 'No encontramos este cliente.', duplicate: 'Ese cliente ya existe con otros datos.', changed: 'Alguien cambió este cliente. Revisa los datos actuales.' },
};

export async function clientName(tx: Transaction, id: string): Promise<string | undefined> {
  return (await tx.execute<{ name: string }>(sql`select name from clients where id = ${id}`)).rows[0]?.name;
}

export async function countActiveProjects(tx: Transaction, clientId: string): Promise<number> {
  const { rows } = await tx.execute<{ count: number }>(sql`select count(*)::int as count from projects where client_id = ${clientId} and status = 'active'`);
  return rows[0]!.count;
}

export type ListedClient = Client & { active_projects: number; suspended_projects: number; contract_cents: number; balance_cents: number };
export type ClientFilter = {
  archived: boolean;
  /** Limits the projects and the money to these projects, for a role that does not see the rest. */
  projectIds?: string[];
  search: string;
  balance: 'all' | 'owed' | 'overdue';
  projects: 'all' | 'active' | 'none';
  order: 'name' | 'balance' | 'recent';
};

// The value to sort by, as a text that a cursor can carry, and how to read it back.
const orders = {
  name: { key: sql`lower(c.name)`, type: sql`text`, direction: sql`asc`, next: sql`>`, accepts: () => true },
  balance: { key: sql`money.balance`, type: sql`bigint`, direction: sql`desc`, next: sql`<`, accepts: (place: string) => /^\d{1,15}$/.test(place) },
  recent: { key: sql`c.created_at`, type: sql`timestamptz`, direction: sql`desc`, next: sql`<`, accepts: (place: string) => /^\d{4}-/.test(place) && !Number.isNaN(Date.parse(place)) },
};
/** Without accents or capitals, so "garcia" finds "García". */
export const plain = (value: SQL) => sql`translate(lower(${value}), 'áéíóúüñ', 'aeiouun')`;

/** A phone is typed with spaces or the country code. Letters mean that it is not a phone. */
export const phoneIn = (search: string) => {
  const digits = search.replace(/\D/g, '');
  return digits.length >= 3 && !/[^\d\s()+.-]/.test(search) ? digits.slice(-10) : undefined;
};

function matches(search: string): SQL {
  const digits = phoneIn(search);
  const texts = ['name', 'contact_name', 'email'].map((name) => sql`position(${plain(sql`${search}::text`)} in ${plain(sql`c.${sql.identifier(name)}`)}) > 0`);
  if (digits) texts.push(sql`position(${digits}::text in c.phone) > 0`);
  return sql`and (${sql.join(texts, sql` or `)})`;
}

const visible = (column: SQL, projectIds?: string[]) => (projectIds ? sql`and ${column} = any(${sql.param(projectIds)}::uuid[])` : sql``);
/** The clients of a filter, with their projects and their money. */
const listed = ({ archived, projectIds, search, balance, projects }: ClientFilter) => sql`
  from clients c
  cross join lateral (
    select count(*) filter (where p.status = 'active')::int as active, count(*) filter (where p.status = 'suspended')::int as suspended, coalesce(sum(p.contract_cents) filter (where p.status <> 'cancelled'), 0)::bigint as contract
    from projects p where p.client_id = c.id ${visible(sql`p.id`, projectIds)}) works
  cross join lateral (
    select coalesce(sum(r.total_cents - r.paid_cents), 0)::bigint as balance,
      coalesce(sum(r.total_cents - r.paid_cents) filter (where r.due_date < (now() at time zone o.timezone)::date), 0)::bigint as overdue
    from receivables r join organizations o on o.id = r.organization_id
    where r.client_id = c.id and r.status <> 'cancelled' ${visible(sql`r.project_id`, projectIds)}) money
  where (c.archived_at is not null) = ${archived} ${search ? matches(search) : sql``}
    ${{ all: sql``, owed: sql`and money.balance > 0`, overdue: sql`and money.overdue > 0` }[balance]}
    ${{ all: sql``, active: sql`and works.active > 0`, none: sql`and works.active = 0` }[projects]}`;

/** Clients with their projects, what was agreed and what they owe today. Each one brings its place in the order, for the next page. */
export async function listClients(tx: Transaction, { after, limit }: Page, filter: ClientFilter): Promise<(ListedClient & { place: string })[]> {
  const { key, type, direction, next, accepts } = orders[filter.order];
  // The place says its order: a page of one order is not valid in another.
  const place = after?.[0].slice(filter.order.length + 1) ?? '';
  if (after && !(after[0].startsWith(`${filter.order}:`) && accepts(place))) throw new AppError('VALIDATION_FAILED', 'No pudimos leer esta lista. Vuelve a abrirla.');
  const { rows } = await tx.execute<ListedClient & { place: string }>(sql`
    select ${clients.columns}, works.active as active_projects, works.suspended as suspended_projects, works.contract::float8 as contract_cents, money.balance::float8 as balance_cents, ${`${filter.order}:`}::text || (${key})::text as place
    ${listed(filter)} ${after ? sql`and (${key}, c.id) ${next} (${place}::${type}, ${after[1]}::uuid)` : sql``}
    order by ${key} ${direction}, c.id ${direction} limit ${limit + 1}`);
  return rows;
}

export type ClientTotals = { count: number; contract_cents: number; balance_cents: number };
/** Of the whole list, with its filter, and not only of the page. */
export async function clientTotals(tx: Transaction, filter: ClientFilter): Promise<ClientTotals> {
  const { rows } = await tx.execute<ClientTotals>(sql`select count(*)::int as count, coalesce(sum(works.contract), 0)::float8 as contract_cents, coalesce(sum(money.balance), 0)::float8 as balance_cents ${listed(filter)}`);
  return rows[0]!;
}

export type ClientProject = { id: string; name: string; status: string; contract_cents: number; collected_cents: number; withheld_cents: number };
/** The projects of a client, with what was agreed, collected and withheld of the contract, without VAT. The newest first. */
export async function projectsOfClient(tx: Transaction, clientId: string, projectIds?: string[]): Promise<ClientProject[]> {
  const { rows } = await tx.execute<ClientProject>(sql`
    select p.id, p.name, p.status, p.contract_cents::float8 as contract_cents, ${collectedOfContract(sql`p.id`)}::float8 as collected_cents,
      ${withheldOfContract(sql`p.id`)}::float8 as withheld_cents
    from projects p where p.client_id = ${clientId} ${visible(sql`p.id`, projectIds)} order by p.start_date desc, p.id`);
  return rows;
}

export type OwedByClient = { client_since: string; pending_cents: number; overdue_cents: number; next_due_date: string | null };
/** What a client has to pay in their accounts, with VAT, and since when they are a client. */
export async function owedByClient(tx: Transaction, clientId: string, projectIds?: string[]): Promise<OwedByClient> {
  const { rows } = await tx.execute<OwedByClient>(sql`
    select coalesce(sum(r.total_cents - r.paid_cents), 0)::float8 as pending_cents, coalesce(sum(r.total_cents - r.paid_cents) filter (where r.due_date < (now() at time zone o.timezone)::date), 0)::float8 as overdue_cents, min(r.due_date)::text as next_due_date,
      (select (c.created_at at time zone z.timezone)::date::text from clients c join organizations z on z.id = c.organization_id where c.id = ${clientId}) as client_since
    from receivables r join organizations o on o.id = r.organization_id where r.client_id = ${clientId} and r.status in ('open', 'partial') ${visible(sql`r.project_id`, projectIds)}`);
  return rows[0]!;
}
