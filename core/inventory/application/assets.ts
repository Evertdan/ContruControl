import { z } from 'zod';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { AppError } from '@/core/shared/errors';
import { authorize, permissions, type Action } from '@/core/shared/permissions';
import { recordChange } from '@/db/activity';
import { applyEvent, assets, firstEvent, historyOf, listAssets, nextCode, setCode, type Asset, type ListedAsset } from '@/db/assets';
import { database, type Database } from '@/db/client';
import { employees } from '@/db/employees';
import { filesOf, linkPhoto } from '@/db/files';
import { findPlace, type Place } from '@/db/places';
import { findProject } from '@/db/projects';
import { createRecord, editRecord, findRecord, findRecords } from '@/db/records';
import { withOrganization, type Transaction } from '@/db/tenant';
import { optional, readFields, requiredText, text } from '@/lib/server/fields';
import { readPage, toPage } from '@/lib/server/page';
import { reachPlace } from './places';

export const invalid = 'Revisa los datos de la herramienta.';
export const wrong = (field: string, message: string) => new AppError('VALIDATION_FAILED', invalid, { [field]: message });
const uuid = z.uuid().toLowerCase();
const version = z.int().positive();
const place = z.uuid('Elige una bodega u obra.').toLowerCase();
const fields = { name: requiredText(200), serial_number: optional(text(100)).default(null), value_cents: z.int('Escribe el valor.').min(0, 'Escribe un valor de cero o más.').max(100_000_000_00, 'Revisa el valor: es demasiado grande.') };
const newAsset = z.strictObject({ id: uuid, ...fields, location_id: place, responsible_employee_id: uuid.nullable().default(null) });
/** Here a missing serial number is a mistake: it would erase the saved one. */
const changes = z.strictObject({ version, ...fields, serial_number: optional(text(100)) });
const filters = z.object({ q: text(100).default(''), status: z.enum(['available', 'in_use', 'in_transit', 'rented', 'in_repair', 'retired']).optional(), location_id: uuid.optional(), late: z.stringbool().default(false) });

const reachOf = (person: AuthContext, action: Action) => (authorize(person, action) === 'organization' ? undefined : person.projectIds);
/** What it is worth or rented for is only for who sees costs. */
const shown = (person: AuthContext, one: ListedAsset) => {
  if (permissions['project.read_costs'][person.role]) return one;
  const { value_cents: _, rental, ...rest } = one;
  return { ...rest, rental: rental && { id: rental.id, renter_name: rental.renter_name, starts_on: rental.starts_on, expected_return_on: rental.expected_return_on, is_late: rental.is_late } };
};

/** A piece in a project of others does not exist for this person. */
export async function reachAsset(tx: Transaction, person: AuthContext, action: Action, id: string, lock = false): Promise<{ asset: Asset; from: Place | undefined }> {
  const projectIds = reachOf(person, action);
  const asset = (await findRecord(tx, assets, id, lock)) as Asset;
  const from = asset.location_id ? await findPlace(tx, asset.location_id) : undefined;
  if (projectIds && from?.project_id && !projectIds.includes(from.project_id)) throw new AppError('NOT_FOUND', assets.messages.missing);
  return { asset, from };
}

/** Where a piece goes. Nobody takes one to a project that is stopped. */
export async function destination(tx: Transaction, person: AuthContext, action: Action, id: string): Promise<Place> {
  const to = await reachPlace(tx, person, action, id);
  if (to.project_id && (await findProject(tx, to.project_id)).status !== 'active') throw new AppError('INVALID_TRANSITION', 'Esa obra está detenida. Elige otro lugar.');
  return to;
}

export async function responsibleOf(tx: Transaction, id: string | null) {
  if (!id) return undefined;
  const [one] = (await findRecords(tx, employees, [id])) as unknown as { name: string; status: string }[];
  if (!one || one.status === 'terminated') throw wrong('responsible_employee_id', 'Elige a alguien que trabaje en la empresa.');
  return one;
}

export async function detailOf(tx: Transaction, person: AuthContext, id: string) {
  const projectIds = reachOf(person, 'inventory.read');
  const [one] = await listAssets(tx, { limit: 1 }, { id, q: '', projectIds });
  if (!one) throw new AppError('NOT_FOUND', assets.messages.missing);
  return { ...shown(person, one), photos: await filesOf(tx, 'asset', one.id), history: await historyOf(tx, one.id, projectIds) };
}

/** Registers a piece, with where it is and who has it. */
export async function createAsset(person: AuthContext, input: unknown, db: Database = database()) {
  authorize(person, 'inventory.adjust');
  const { id, location_id, responsible_employee_id, ...asked } = readFields(newAsset, input, invalid);
  return withOrganization(db, person.organizationId, async (tx) => {
    const projectId = (await findPlace(tx, location_id))?.project_id;
    const { created } = await createRecord(tx, assets, { ...person, ...(projectId && { projectId }) }, id, asked, `Agregó la herramienta ${asked.name}.`, {
      value: JSON.stringify([location_id, responsible_employee_id]),
      read: async () => { const first = await firstEvent(tx, id); return JSON.stringify([first?.to_location_id, first?.responsible_employee_id]); },
      attach: async (record) => record,
      save: async () => {
        await destination(tx, person, 'inventory.adjust', location_id);
        await responsibleOf(tx, responsible_employee_id);
        await applyEvent(tx, person, { id: crypto.randomUUID(), asset_id: id, type: 'created', to_status: responsible_employee_id ? 'in_use' : 'available', from_location_id: null, to_location_id: location_id, responsible_employee_id, notes: null });
        await setCode(tx, id, await nextCode(tx, person.organizationId));
      },
    });
    return { record: await detailOf(tx, person, id), created };
  });
}

export async function getAssets(person: AuthContext, query: URLSearchParams, db: Database = database()) {
  const projectIds = reachOf(person, 'inventory.read');
  const page = readPage(query);
  const filter = readFields(filters, Object.fromEntries(query), 'No pudimos leer esta lista. Vuelve a abrirla.');
  const { data, next_cursor } = toPage(await withOrganization(db, person.organizationId, (tx) => listAssets(tx, page, { ...filter, projectIds })), page, ({ name }) => name);
  return { data: data.map((one) => shown(person, one)), next_cursor };
}

export async function getAsset(person: AuthContext, id: string, db: Database = database()) {
  authorize(person, 'inventory.read');
  return withOrganization(db, person.organizationId, async (tx) => detailOf(tx, person, (await findRecord(tx, assets, id)).id));
}

export async function editAsset(person: AuthContext, id: string, input: unknown, db: Database = database()) {
  authorize(person, 'inventory.adjust');
  const { version: seen, ...asked } = readFields(changes, input, invalid);
  return withOrganization(db, person.organizationId, async (tx) => {
    const { asset, from } = await reachAsset(tx, person, 'inventory.adjust', id, true);
    if (asset.status === 'retired') throw new AppError('INVALID_TRANSITION', 'Esta herramienta ya se dio de baja.');
    await editRecord(tx, assets, { ...person, ...(from?.project_id && { projectId: from.project_id }) }, id, seen, asked, `Editó la herramienta ${asset.code} ${asked.name}.`);
    return detailOf(tx, person, asset.id);
  });
}

/** Links a photo that is being uploaded. */
export async function addAssetPhoto(tx: Transaction, person: AuthContext, fileId: string, assetId: string): Promise<void> {
  authorize(person, 'inventory.adjust');
  const { asset, from } = await reachAsset(tx, person, 'inventory.adjust', assetId);
  const { organizationId, userId } = person;
  if (await linkPhoto(tx, { id: fileId, organizationId, createdBy: userId }, { type: 'asset', id: asset.id }, {})) {
    await recordChange(tx, { organizationId, userId, projectId: from?.project_id ?? undefined, action: 'inventory.adjust', entityType: 'asset', entityId: asset.id, summary: `Agregó una foto de ${asset.code} ${asset.name}.` });
  }
}
