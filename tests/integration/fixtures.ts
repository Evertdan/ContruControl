import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import type { Database } from '@/db/client';
import { withOrganization, type Transaction } from '@/db/tenant';

/** A fictional company with one client and one project. `run` works as that company. */
export async function createCompany(app: Database) {
  const [id, client, project] = [randomUUID(), randomUUID(), randomUUID()];
  const run = <T>(work: (tx: Transaction) => Promise<T>) => withOrganization(app, id, work);
  await app.execute(sql`insert into organizations (id, clerk_org_id, name) values (${id}, ${id}, 'Constructora ficticia')`);
  await run(async (tx) => {
    await tx.execute(sql`insert into clients (id, organization_id, created_by, name, contact_name, phone) values (${client}, ${id}, 'user', 'Cliente ficticio', 'Contacto', '5500000000')`);
    await tx.execute(sql`insert into projects (id, organization_id, created_by, client_id, name, location, contract_cents, tax_rate, start_date, execution_days) values (${project}, ${id}, 'user', ${client}, 'Casa de prueba', 'Puebla', 100, 0.16, '2026-01-05', 30)`);
  });
  return { id, project, run };
}

/** Message of a query that must fail; 'none' when it does not. */
export const reason = (query: Promise<unknown>): Promise<string> => query.then(() => 'none', (error) => error.cause?.message);
