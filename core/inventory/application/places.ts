import { z } from 'zod';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { AppError } from '@/core/shared/errors';
import { authorize, type Action } from '@/core/shared/permissions';
import { database, type Database } from '@/db/client';
import { holdPlace, isInUse, listPlaces, places, type Place } from '@/db/places';
import { archiveRecord, createRecord, editRecord, findRecord } from '@/db/records';
import { withOrganization, type Transaction } from '@/db/tenant';
import { readFields, requiredText } from '@/lib/server/fields';
import { readPage, toPage } from '@/lib/server/page';

const invalid = 'Revisa los datos de la bodega.';
const newWarehouse = z.strictObject({ id: z.uuid().toLowerCase(), name: requiredText(200) });
const changes = z.strictObject({ version: z.int().positive(), name: requiredText(200) });
const filters = z.object({ archived: z.stringbool().default(false) });
const missing = () => new AppError('NOT_FOUND', places.messages.missing);

/** A warehouse is of the whole company; the place of a project is only for who is in it. */
const reaches = (person: AuthContext, action: Action, { project_id }: Place) => authorize(person, action) === 'organization' || !project_id || person.projectIds.includes(project_id);

/** The place where something is delivered or moved. It stays open until the transaction ends. */
export async function reachPlace(tx: Transaction, person: AuthContext, action: Action, id: string): Promise<Place> {
  const place = await holdPlace(tx, id);
  if (!place || !reaches(person, action, place)) throw missing();
  if (place.archived_at) throw new AppError('INVALID_TRANSITION', 'Esa bodega está archivada. Elige otra.');
  return place;
}

/** The place of a project follows its project. */
async function warehouse(tx: Transaction, id: string) {
  if ((await findRecord(tx, places, id)).kind !== 'warehouse') throw new AppError('INVALID_TRANSITION', 'Este lugar es de una obra. Cámbialo desde la obra.');
}

export async function createWarehouse(person: AuthContext, input: unknown, db: Database = database()) {
  authorize(person, 'warehouse.write');
  const { id, name } = readFields(newWarehouse, input, invalid);
  return withOrganization(db, person.organizationId, (tx) => createRecord(tx, places, person, id, { name, kind: 'warehouse' }, `Creó la bodega ${name}.`));
}

export async function getPlaces(person: AuthContext, query: URLSearchParams, db: Database = database()) {
  const projectIds = authorize(person, 'inventory.read') === 'organization' ? undefined : person.projectIds;
  const page = readPage(query);
  const { archived } = readFields(filters, Object.fromEntries(query), 'No pudimos leer esta lista. Vuelve a abrirla.');
  const { data, next_cursor } = toPage(await withOrganization(db, person.organizationId, (tx) => listPlaces(tx, page, { archived, projectIds })), page, ({ place }) => place);
  return { data: data.map(({ place, ...one }) => one), next_cursor };
}

export async function getPlace(person: AuthContext, id: string, db: Database = database()): Promise<Place> {
  authorize(person, 'inventory.read');
  const place = (await withOrganization(db, person.organizationId, (tx) => findRecord(tx, places, id))) as Place;
  if (!reaches(person, 'inventory.read', place)) throw missing();
  return place;
}

export async function editWarehouse(person: AuthContext, id: string, input: unknown, db: Database = database()) {
  authorize(person, 'warehouse.write');
  const { version, name } = readFields(changes, input, invalid);
  return withOrganization(db, person.organizationId, async (tx) => {
    await warehouse(tx, id);
    return editRecord(tx, places, person, id, version, { name, kind: 'warehouse' }, `Editó la bodega ${name}.`);
  });
}

/** One with something inside stays: nobody would find it. */
export async function archiveWarehouse(person: AuthContext, id: string, archived: boolean, db: Database = database()) {
  authorize(person, 'warehouse.write');
  return withOrganization(db, person.organizationId, async (tx) => {
    await warehouse(tx, id);
    return archiveRecord(tx, places, person, id, archived, ({ name }) => `la bodega ${name}`, async (record) => {
      if (archived && (await isInUse(tx, record.id))) throw new AppError('INVALID_TRANSITION', 'Esta bodega tiene material, herramienta o pedidos por recibir. Trasládalos antes de archivarla.');
    });
  });
}
