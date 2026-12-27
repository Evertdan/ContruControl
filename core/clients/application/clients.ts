import type { AuthContext } from '@/core/access/application/get-auth-context';
import { AppError } from '@/core/shared/errors';
import { authorize } from '@/core/shared/permissions';
import { clients, clientTotals, countActiveProjects, listClients, type Client, type ListedClient } from '@/db/clients';
import { database, type Database } from '@/db/client';
import { archiveRecord, createRecord, editRecord, findRecord } from '@/db/records';
import { withOrganization } from '@/db/tenant';
import { readFields } from '@/lib/server/fields';
import { readPage, toPage } from '@/lib/server/page';
import { clientChanges, clientQuery, newClient } from './client-input.ts';

const invalid = 'Revisa los datos del cliente.';

export async function createClient(person: AuthContext, input: unknown, db: Database = database()) {
  authorize(person, 'client.write');
  const { id, ...fields } = readFields(newClient, input, invalid);
  return withOrganization(db, person.organizationId, (tx) => createRecord(tx, clients, person, id, fields, `Registró a ${fields.name}.`));
}

export async function getClient(person: AuthContext, id: string, db: Database = database()): Promise<Client> {
  authorize(person, 'client.read');
  return withOrganization(db, person.organizationId, (tx) => findRecord(tx, clients, id));
}

export async function getClients(person: AuthContext, query: URLSearchParams, db: Database = database()) {
  authorize(person, 'client.read');
  const page = readPage(query);
  const { q: search, ...filter } = readFields(clientQuery, Object.fromEntries(query), 'No pudimos leer esta lista. Vuelve a abrirla.');
  // Every client is visible, but a manager only sees the money of their projects.
  const projectIds = authorize(person, 'income.read') === 'organization' ? undefined : person.projectIds;
  const [rows, totals] = await withOrganization(db, person.organizationId, async (tx) => [await listClients(tx, page, { ...filter, search, projectIds }), await clientTotals(tx, { ...filter, search, projectIds })] as const);
  const { data, next_cursor } = toPage(rows, page, ({ place }) => place);
  return { data: data.map(({ place, ...client }): ListedClient => client), next_cursor, totals };
}

export async function editClient(person: AuthContext, id: string, input: unknown, db: Database = database()): Promise<Client> {
  authorize(person, 'client.write');
  const { version, ...fields } = readFields(clientChanges, input, invalid);
  return withOrganization(db, person.organizationId, (tx) => editRecord(tx, clients, person, id, version, fields, `Editó a ${fields.name}.`));
}

/** The client stays in the history of its quotes and projects. */
export async function archiveClient(person: AuthContext, id: string, archived: boolean, db: Database = database()): Promise<Client> {
  authorize(person, 'client.write');
  return withOrganization(db, person.organizationId, (tx) =>
    archiveRecord(tx, clients, person, id, archived, ({ name }) => `a ${name}`, async (client) => {
      const projects = archived ? await countActiveProjects(tx, client.id) : 0;
      const active = projects === 1 ? '1 obra activa. Termínala o cancélala' : `${projects} obras activas. Termínalas o cancélalas`;
      if (projects > 0) throw new AppError('CLIENT_HAS_ACTIVE_PROJECTS', `${client.name} tiene ${active} antes de archivarlo.`);
    }));
}
