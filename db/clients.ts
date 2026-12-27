import { sql } from 'drizzle-orm';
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

/**
 * Clients by name, with their active projects and what they owe today. `projectIds` limits both
 * numbers to those projects, for a role that does not see the rest.
 */
export async function listClients(tx: Transaction, { after, limit }: Page, archived: boolean, projectIds?: string[]): Promise<ListedClient[]> {
  const visible = (column: string) => (projectIds ? sql`and ${sql.raw(column)} = any(${sql.param(projectIds)}::uuid[])` : sql``);
  const { rows } = await tx.execute<Client & { active_projects: number; balance: string }>(sql`
    select ${clients.columns},
      (select count(*)::int from projects p where p.client_id = c.id and p.status = 'active' ${visible('p.id')}) as active_projects,
      (select coalesce(sum(r.total_cents - r.paid_cents), 0) from receivables r where r.client_id = c.id and r.status <> 'cancelled' ${visible('r.project_id')}) as balance
    from clients c
    where (c.archived_at is not null) = ${archived} ${after ? sql`and (lower(c.name), c.id) > (lower(${after[0]}), ${after[1]}::uuid)` : sql``}
    order by lower(c.name), c.id limit ${limit + 1}`);
  return rows.map(({ balance, ...client }) => ({ ...client, balance_cents: Number(balance) }));
}
