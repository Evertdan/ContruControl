import { z } from 'zod';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { AppError } from '@/core/shared/errors';
import { authorize, permissions } from '@/core/shared/permissions';
import { recordChange } from '@/db/activity';
import { database, type Database } from '@/db/client';
import { filesOf, linkPhoto } from '@/db/files';
import { addStart, findPlace, findStart, isMeasured, listMaterials, materials, type Material } from '@/db/materials';
import { offersOf } from '@/db/products';
import { archiveRecord, createRecord, editRecord, findRecord } from '@/db/records';
import { withOrganization, type Transaction } from '@/db/tenant';
import { decimal, optional, readFields, requiredText, text } from '@/lib/server/fields';
import { readPage, toPage } from '@/lib/server/page';

const invalid = 'Revisa los datos del material.';
const quantity = decimal(4, 'Escribe una cantidad de cero o más.');
const uuid = z.uuid().toLowerCase();
const fields = { name: requiredText(200), unit: text(20).min(1, 'Escribe la unidad.'), category: optional(text(100)).default(null) };
const start = z.strictObject({ location_id: uuid, quantity: quantity.default('0'), unit_cost_cents: z.int('Escribe el costo.').min(0, 'Escribe un costo de cero o más.').max(100_000_000_00, 'Revisa el costo: es demasiado grande.').default(0), minimum_quantity: quantity.nullable().default(null) });
const newMaterial = z.strictObject({ id: uuid, ...fields, start: start.nullable().default(null) });
const changes = z.strictObject({ version: z.int().positive(), name: fields.name, unit: fields.unit, category: optional(text(100)) });
const filters = z.object({ archived: z.stringbool().default(false), q: text(100).default(''), offers: z.stringbool().default(false) });

/** What it cost is only for who sees costs. */
const shown = (person: AuthContext, { last_cost_cents, ...material }: Material) => ({ ...material, ...(permissions['project.read_costs'][person.role] && { last_cost_cents }) });

/** A warehouse is of the whole company; the material of a project is handled by who is in it. */
async function reachPlace(tx: Transaction, person: AuthContext, id: string) {
  const place = await findPlace(tx, id);
  const scope = authorize(person, 'inventory.adjust');
  if (!place || (place.project_id && scope !== 'organization' && !person.projectIds.includes(place.project_id))) throw new AppError('NOT_FOUND', 'No encontramos esa bodega u obra.');
  if (place.archived_at) throw new AppError('INVALID_TRANSITION', 'Esa bodega está archivada. Elige otra.');
  return place;
}

/** Registers a material, with what there is of it in one place and from how much on to order more. */
export async function createMaterial(person: AuthContext, input: unknown, db: Database = database()) {
  authorize(person, 'material.write');
  const { id, start: first, ...asked } = readFields(newMaterial, input, invalid);
  const { quantity: count = '0', unit_cost_cents = 0, minimum_quantity = null } = first ?? {};
  // The place only matters with something in it.
  const said = { location_id: first && (Number(count) > 0 || minimum_quantity !== null) ? first.location_id : null, quantity: count, unit_cost_cents, minimum_quantity };
  return withOrganization(db, person.organizationId, async (tx) => {
    const { created } = await createRecord(tx, materials, person, id, asked, `Agregó el material ${asked.name}.`, {
      value: JSON.stringify(said),
      read: async () => JSON.stringify(await findStart(tx, id)),
      attach: async (record) => record,
      save: async () => {
        if (first) await reachPlace(tx, person, first.location_id);
        await addStart(tx, person, id, said);
      },
    });
    return { record: shown(person, (await findRecord(tx, materials, id)) as Material), created };
  });
}

/** With `offers`, each one says who sells it, to compare several at once. */
export async function getMaterials(person: AuthContext, query: URLSearchParams, db: Database = database()) {
  authorize(person, 'material.read');
  const page = readPage(query);
  const filter = readFields(filters, Object.fromEntries(query), 'No pudimos leer esta lista. Vuelve a abrirla.');
  if (filter.offers) authorize(person, 'product.read');
  return withOrganization(db, person.organizationId, async (tx) => {
    const { data, next_cursor } = toPage(await listMaterials(tx, page, filter), page, ({ name }) => name);
    const offers = filter.offers ? await offersOf(tx, data.map(({ id }) => id)) : [];
    return { data: data.map((material) => ({ ...shown(person, material), ...(filter.offers && { offers: offers.filter(({ material_id }) => material_id === material.id) }) })), next_cursor };
  });
}

export async function getMaterial(person: AuthContext, id: string, db: Database = database()) {
  authorize(person, 'material.read');
  return withOrganization(db, person.organizationId, async (tx) => {
    const material = (await findRecord(tx, materials, id)) as Material;
    return { ...shown(person, material), photos: await filesOf(tx, 'material', material.id) };
  });
}

export async function editMaterial(person: AuthContext, id: string, input: unknown, db: Database = database()) {
  authorize(person, 'material.write');
  const { version, ...asked } = readFields(changes, input, invalid);
  return withOrganization(db, person.organizationId, async (tx) => {
    const before = await findRecord(tx, materials, id, true);
    // 40 sacks would become 40 tons.
    if (before.unit !== asked.unit && (await isMeasured(tx, before.id))) throw new AppError('VALIDATION_FAILED', invalid, { unit: 'Ya hay existencias o precios en esta unidad. Registra otro material.' });
    return shown(person, (await editRecord(tx, materials, person, id, version, asked, `Editó el material ${asked.name}.`)) as Material);
  });
}

export async function archiveMaterial(person: AuthContext, id: string, archived: boolean, db: Database = database()) {
  authorize(person, 'material.write');
  return withOrganization(db, person.organizationId, async (tx) => shown(person, (await archiveRecord(tx, materials, person, id, archived, ({ name }) => `el material ${name}`)) as Material));
}

/** Links a photo that is being uploaded. */
export async function addMaterialPhoto(tx: Transaction, person: AuthContext, fileId: string, materialId: string): Promise<void> {
  authorize(person, 'material.write');
  const { id, name } = await findRecord(tx, materials, materialId);
  const { organizationId, userId } = person;
  if (await linkPhoto(tx, { id: fileId, organizationId, createdBy: userId }, { type: 'material', id }, {})) {
    await recordChange(tx, { organizationId, userId, action: 'material.write', entityType: 'material', entityId: id, summary: `Agregó una foto del material ${name}.` });
  }
}
