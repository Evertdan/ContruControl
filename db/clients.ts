import { sql } from 'drizzle-orm';
import type { Page } from '@/lib/server/page';
import type { Transaction } from './tenant';

export type ClientFields = Record<'name' | 'contact_name' | 'phone', string> & Record<'email' | 'address' | 'city' | 'rfc' | 'notes', string | null>;
export type Client = ClientFields & { id: string; version: number; archived_at: string | null };

const columns = sql.raw('c.id, c.name, c.contact_name, c.phone, c.email, c.address, c.city, c.rfc, c.notes, c.version, c.archived_at');

/** Whether it is new; a client already registered stays as it was. */
export async function insertClient(tx: Transaction, organizationId: string, userId: string, id: string, client: ClientFields): Promise<boolean> {
  const { rowCount } = await tx.execute(sql`
    insert into clients (id, organization_id, created_by, name, contact_name, phone, email, address, city, rfc, notes)
    values (${id}, ${organizationId}, ${userId}, ${client.name}, ${client.contact_name}, ${client.phone}, ${client.email}, ${client.address}, ${client.city}, ${client.rfc}, ${client.notes})
    on conflict (id) do nothing`);
  return rowCount === 1;
}

/** With `lock`, nobody else can change it until the transaction ends. */
export async function findClient(tx: Transaction, id: string, lock = false): Promise<Client | undefined> {
  const { rows } = await tx.execute<Client>(sql`select ${columns} from clients c where c.id = ${id} ${lock ? sql`for update` : sql``}`);
  return rows[0];
}

export async function updateClient(tx: Transaction, id: string, client: ClientFields): Promise<void> {
  await tx.execute(sql`
    update clients set name = ${client.name}, contact_name = ${client.contact_name}, phone = ${client.phone}, email = ${client.email}, address = ${client.address},
      city = ${client.city}, rfc = ${client.rfc}, notes = ${client.notes}, version = version + 1, updated_at = now()
    where id = ${id}`);
}

export async function setClientArchived(tx: Transaction, id: string, archived: boolean): Promise<void> {
  await tx.execute(sql`update clients set archived_at = ${archived ? sql`now()` : null}, version = version + 1, updated_at = now() where id = ${id}`);
}

export async function countActiveProjects(tx: Transaction, clientId: string): Promise<number> {
  const { rows } = await tx.execute<{ count: number }>(sql`select count(*)::int as count from projects where client_id = ${clientId} and status = 'active'`);
  return rows[0]!.count;
}

export type ListedClient = Client & { active_projects: number; balance_cents: number };

/**
 * Clients by name, with their active projects and what they owe today. `projectIds` limits both
 * numbers to those projects, for a role that does not see the rest.
 */
export async function listClients(tx: Transaction, { after, limit }: Page, archived: boolean, projectIds?: string[]): Promise<ListedClient[]> {
  const visible = (column: string) => (projectIds ? sql`and ${sql.raw(column)} = any(${sql.param(projectIds)}::uuid[])` : sql``);
  const { rows } = await tx.execute<Client & { active_projects: number; balance: string }>(sql`
    select ${columns},
      (select count(*)::int from projects p where p.client_id = c.id and p.status = 'active' ${visible('p.id')}) as active_projects,
      (select coalesce(sum(r.total_cents - r.paid_cents), 0) from receivables r where r.client_id = c.id and r.status <> 'cancelled' ${visible('r.project_id')}) as balance
    from clients c
    where (c.archived_at is not null) = ${archived} ${after ? sql`and (lower(c.name), c.id) > (lower(${after[0]}), ${after[1]}::uuid)` : sql``}
    order by lower(c.name), c.id limit ${limit + 1}`);
  return rows.map(({ balance, ...client }) => ({ ...client, balance_cents: Number(balance) }));
}
