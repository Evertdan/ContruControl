import { sql, type SQL } from 'drizzle-orm';
import { AppError } from '@/core/shared/errors';
import type { Page } from '@/lib/server/page';
import type { Kind, Saved } from './records';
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

export async function countActiveProjects(tx: Transaction, clientId: string): Promise<number> {
  const { rows } = await tx.execute<{ count: number }>(sql`select count(*)::int as count from projects where client_id = ${clientId} and status = 'active'`);
  return rows[0]!.count;
}

export type ListedClient = Client & { active_projects: number; balance_cents: number };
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

/** Clients with their active projects and what they owe today. Each one brings its place in the order, for the next page. */
export async function listClients(tx: Transaction, { after, limit }: Page, filter: ClientFilter): Promise<(ListedClient & { place: string })[]> {
  const { key, type, direction, next, accepts } = orders[filter.order];
  // The place says its order: a page of one order is not valid in another.
  const place = after?.[0].slice(filter.order.length + 1) ?? '';
  if (after && !(after[0].startsWith(`${filter.order}:`) && accepts(place))) throw new AppError('VALIDATION_FAILED', 'No pudimos leer esta lista. Vuelve a abrirla.');
  const visible = (column: SQL) => (filter.projectIds ? sql`and ${column} = any(${sql.param(filter.projectIds)}::uuid[])` : sql``);
  const conditions = [
    filter.search ? matches(filter.search) : sql``,
    { all: sql``, owed: sql`and money.balance > 0`, overdue: sql`and money.overdue > 0` }[filter.balance],
    { all: sql``, active: sql`and works.active > 0`, none: sql`and works.active = 0` }[filter.projects],
    after ? sql`and (${key}, c.id) ${next} (${place}::${type}, ${after[1]}::uuid)` : sql``,
  ];
  const { rows } = await tx.execute<ListedClient & { place: string }>(sql`
    select ${clients.columns}, works.active as active_projects, money.balance::float8 as balance_cents, ${`${filter.order}:`}::text || (${key})::text as place
    from clients c
    cross join lateral (select count(*)::int as active from projects p where p.client_id = c.id and p.status = 'active' ${visible(sql`p.id`)}) works
    cross join lateral (
      select coalesce(sum(r.total_cents - r.paid_cents), 0)::bigint as balance,
        coalesce(sum(r.total_cents - r.paid_cents) filter (where r.due_date < (now() at time zone o.timezone)::date), 0)::bigint as overdue
      from receivables r join organizations o on o.id = r.organization_id
      where r.client_id = c.id and r.status <> 'cancelled' ${visible(sql`r.project_id`)}) money
    where (c.archived_at is not null) = ${filter.archived} ${sql.join(conditions, sql` `)}
    order by ${key} ${direction}, c.id ${direction} limit ${limit + 1}`);
  return rows;
}
