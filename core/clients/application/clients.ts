import type { z } from 'zod';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { AppError } from '@/core/shared/errors';
import { authorize } from '@/core/shared/permissions';
import { recordChange } from '@/db/activity';
import { countActiveProjects, findClient, insertClient, listClients, setClientArchived, updateClient, type Client, type ClientFields } from '@/db/clients';
import { database, type Database } from '@/db/client';
import { withOrganization, type Transaction } from '@/db/tenant';
import { toPage, type Page } from '@/lib/server/page';
import { clientChanges, clientFields, newClient } from './client-input.ts';

const uuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function read<T extends z.ZodType>(schema: T, input: unknown): z.infer<T> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) throw new AppError('VALIDATION_FAILED', 'Revisa los datos del cliente.', Object.fromEntries(parsed.error.issues.map(({ path, message }) => [path.join('.'), message])));
  return parsed.data;
}

async function find(tx: Transaction, id: string, lock = false): Promise<Client> {
  const client = uuid.test(id) ? await findClient(tx, id, lock) : undefined;
  if (!client) throw new AppError('NOT_FOUND', 'No encontramos este cliente.');
  return client;
}

const fieldsOf = (client: ClientFields) => Object.fromEntries(clientFields.map((name) => [name, client[name]]));
const isSame = (one: ClientFields, other: ClientFields) => clientFields.every((name) => one[name] === other[name]);
const changeOf = ({ organizationId, userId }: AuthContext, id: string, summary: string) => ({ organizationId, userId, action: 'client.write' as const, entityType: 'client', entityId: id, summary });

/** Asking again with the same id and data answers the client already registered. */
export async function createClient(person: AuthContext, input: unknown, db: Database = database()): Promise<{ client: Client; created: boolean }> {
  authorize(person, 'client.write');
  const { id, ...fields } = read(newClient, input);
  return withOrganization(db, person.organizationId, async (tx) => {
    const created = await insertClient(tx, person.organizationId, person.userId, id, fields);
    const client = await findClient(tx, id);
    if (!client || !isSame(client, fields)) throw new AppError('IDEMPOTENCY_CONFLICT', 'Ese cliente ya existe con otros datos.');
    if (created) await recordChange(tx, { ...changeOf(person, id, `Registró a ${client.name}.`), after: fieldsOf(client) });
    return { client, created };
  });
}

export async function getClient(person: AuthContext, id: string, db: Database = database()): Promise<Client> {
  authorize(person, 'client.read');
  return withOrganization(db, person.organizationId, (tx) => find(tx, id));
}

export async function getClients(person: AuthContext, page: Page, archived: boolean, db: Database = database()) {
  authorize(person, 'client.read');
  // Every client is visible, but a manager only sees the money of their projects.
  const projectIds = authorize(person, 'income.read') === 'organization' ? undefined : person.projectIds;
  const rows = await withOrganization(db, person.organizationId, (tx) => listClients(tx, page, archived, projectIds));
  return toPage(rows, page, ({ name }) => name);
}

export async function editClient(person: AuthContext, id: string, input: unknown, db: Database = database()): Promise<Client> {
  authorize(person, 'client.write');
  const { version, ...fields } = read(clientChanges, input);
  return withOrganization(db, person.organizationId, async (tx) => {
    const before = await find(tx, id, true);
    if (before.version !== version) throw new AppError('VERSION_CONFLICT', 'Alguien cambió este cliente. Revisa los datos actuales.', undefined, before);
    if (isSame(before, fields)) return before;
    await updateClient(tx, before.id, fields);
    await recordChange(tx, { ...changeOf(person, before.id, `Editó a ${fields.name}.`), before: fieldsOf(before), after: fieldsOf(fields) });
    return find(tx, id);
  });
}

/** Archiving or restoring twice changes nothing. The client stays in the history of its quotes and projects. */
export async function archiveClient(person: AuthContext, id: string, archived: boolean, db: Database = database()): Promise<Client> {
  authorize(person, 'client.write');
  return withOrganization(db, person.organizationId, async (tx) => {
    const client = await find(tx, id, true);
    if ((client.archived_at !== null) === archived) return client;
    const projects = archived ? await countActiveProjects(tx, client.id) : 0;
    if (projects > 0) throw new AppError('CLIENT_HAS_ACTIVE_PROJECTS', `${client.name} tiene ${projects === 1 ? '1 obra activa. Termínala o cancélala' : `${projects} obras activas. Termínalas o cancélalas`} antes de archivarlo.`);
    await setClientArchived(tx, client.id, archived);
    await recordChange(tx, { ...changeOf(person, client.id, `${archived ? 'Archivó' : 'Restauró'} a ${client.name}.`), before: { archived: !archived }, after: { archived } });
    return find(tx, id);
  });
}
