import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import type { Role } from '@/core/shared/permissions';
import type { Database } from '@/db/client';
import { withOrganization, type Transaction } from '@/db/tenant';
import { madeCompanies } from './made-companies';

/** A fictional company with one client and one project. `run` works as that company. */
export async function createCompany(app: Database) {
  const [id, client, project] = [randomUUID(), randomUUID(), randomUUID()];
  const run = <T>(work: (tx: Transaction) => Promise<T>) => withOrganization(app, id, work);
  await app.execute(sql`insert into organizations (id, name) values (${id}, 'Constructora ficticia')`);
  madeCompanies.add(id);
  await run(async (tx) => {
    await tx.execute(sql`insert into clients (id, organization_id, created_by, name, contact_name, phone) values (${client}, ${id}, 'user', 'Cliente ficticio', 'Contacto', '5500000000')`);
    await tx.execute(sql`insert into projects (id, organization_id, created_by, client_id, name, location, contract_cents, tax_rate, start_date, execution_days) values (${project}, ${id}, 'user', ${client}, 'Casa de prueba', 'Puebla', 100, 0.16, '2026-01-05', 30)`);
  });
  return { id, project, run };
}

/** The session of a new person of the company with this role. */
export async function signIn(company: Awaited<ReturnType<typeof createCompany>>, role: Role, projects: string[] = []) {
  const [member, userId] = [randomUUID(), randomUUID()];
  await company.run(async (tx) => {
    await tx.execute(sql`insert into team_members (id, organization_id, created_by, user_id, email, role, status) values (${member}, ${company.id}, 'user', ${userId}, ${`${userId}@ejemplo.test`}, ${role}, 'active')`);
    for (const project of projects) await tx.execute(sql`insert into project_members (id, organization_id, created_by, project_id, team_member_id) values (${randomUUID()}, ${company.id}, 'user', ${project}, ${member})`);
  });
  return { userId, organizationId: company.id };
}

/** Message of a query that must fail; 'none' when it does not. */
export const reason = (query: Promise<unknown>): Promise<string> => query.then(() => 'none', (error) => error.cause?.message);
