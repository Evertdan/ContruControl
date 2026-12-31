import { z } from 'zod';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { AppError } from '@/core/shared/errors';
import { chargedTo, valueOf, writtenCost } from '@/core/shared/material-value';
import { measure } from '@/core/shared/measure';
import { authorize, permissions } from '@/core/shared/permissions';
import { recordChange } from '@/db/activity';
import { database, type Database } from '@/db/client';
import { filesOf, linkPhoto } from '@/db/files';
import { addStart, findStart, isMeasured, listMaterials, materials, type Material } from '@/db/materials';
import { findOrganization } from '@/db/organizations';
import { holdPlace } from '@/db/places';
import { offersOf } from '@/db/products';
import { findProject, type SavedProject } from '@/db/projects';
import { archiveRecord, createRecord, editRecord, findRecord } from '@/db/records';
import { chargeMovement } from '@/db/stock';
import { withOrganization, type Transaction } from '@/db/tenant';
import { companyDays } from '@/db/transactions';
import { decimal, optional, readFields, requiredText, text } from '@/lib/server/fields';
import { readPage, toPage } from '@/lib/server/page';
import { reachPlace } from './places';

const invalid = 'Revisa los datos del material.';
const quantity = decimal(4, 'Escribe una cantidad de cero o más.');
const uuid = z.uuid().toLowerCase();
const fields = { name: requiredText(200), unit: text(20).min(1, 'Escribe la unidad.'), category: optional(text(100)).default(null) };
const start = z.strictObject({ location_id: uuid, quantity: quantity.default('0'), unit_cost_cents: z.int('Escribe el costo.').min(0, 'Escribe un costo de cero o más.').max(100_000_000_00, 'Revisa el costo: es demasiado grande.').default(0), minimum_quantity: quantity.nullable().default(null), is_in_costs: z.boolean().nullable().default(null),
  /** Nobody asked it in an older app: then its VAT is not known. */
  is_tax_included: z.boolean().nullable().default(null) });
const newMaterial = z.strictObject({ id: uuid, ...fields, start: start.nullable().default(null) });
const changes = z.strictObject({ version: z.int().positive(), name: fields.name, unit: fields.unit, category: optional(text(100)) });
const filters = z.object({ archived: z.stringbool().default(false), q: text(100).default(''), offers: z.stringbool().default(false) });

/** What it cost is only for who sees costs. */
const shown = (person: AuthContext, { last_cost_cents, ...material }: Material) => ({ ...material, ...(permissions['project.read_costs'][person.role] && { last_cost_cents }) });

/** What a project already had and never paid is charged to it: when it leaves, that is what is given back. */
async function chargeStart(tx: Transaction, person: AuthContext, project: SavedProject, movement: { id: string; day: string }, cents: bigint, summary: string) {
  const { stopped } = await companyDays(tx, person.organizationId, project.status_changed_at);
  if (project.status !== 'active' && (!stopped || movement.day > stopped)) throw new AppError('INVALID_TRANSITION', 'Esa obra está detenida. Solo acepta costos hasta el día en que se detuvo.');
  await chargeMovement(tx, person, movement.id, { project_id: project.id, budget_category_id: null, cents, day: movement.day });
  await recordChange(tx, { organizationId: person.organizationId, userId: person.userId, projectId: project.id, action: 'inventory.adjust', entityType: 'stock_movement', entityId: movement.id, summary });
}

/** Registers a material, with what there is of it in one place and from how much on to order more. */
export async function createMaterial(person: AuthContext, input: unknown, db: Database = database()) {
  authorize(person, 'material.write');
  const { id, start: first, ...asked } = readFields(newMaterial, input, invalid);
  const { quantity: count = '0', unit_cost_cents = 0, minimum_quantity = null, is_in_costs = null, is_tax_included = null } = first ?? {};
  // The place only matters with something in it.
  const start = { location_id: first && (Number(count) > 0 || minimum_quantity !== null) ? first.location_id : null, quantity: count, unit_cost_cents, minimum_quantity };
  return withOrganization(db, person.organizationId, async (tx) => {
    // The project is held before the material, like when it moves.
    const place = first && Number(count) > 0 ? await holdPlace(tx, first.location_id) : undefined;
    const project = place?.project_id ? await findProject(tx, place.project_id, true) : undefined;
    const said = { ...start, is_in_costs: project ? is_in_costs : null, is_tax_included: unit_cost_cents ? is_tax_included : null };
    const { created } = await createRecord(tx, materials, person, id, asked, `Agregó el material ${asked.name}.`, {
      value: JSON.stringify(said),
      read: async () => JSON.stringify(await findStart(tx, id, said.is_tax_included)),
      attach: async (record) => record,
      save: async () => {
        if (first) await reachPlace(tx, person, 'inventory.adjust', first.location_id);
        if (project && is_in_costs === null) throw new AppError('VALIDATION_FAILED', invalid, { 'start.is_in_costs': 'Di si este material ya está en los gastos de la obra.' });
        if (project && !is_in_costs && !unit_cost_cents) throw new AppError('VALIDATION_FAILED', invalid, { 'start.unit_cost_cents': 'Escribe el costo para cargarlo a la obra.' });
        const known = said.is_tax_included === null ? undefined : writtenCost(unit_cost_cents, said.is_tax_included, (await findOrganization(tx, person.organizationId)).tax_rate);
        const cost = known ?? { subtotal: String(unit_cost_cents), total: String(unit_cost_cents) };
        const movement = await addStart(tx, person, id, said, known);
        if (project && place && movement && !is_in_costs) await chargeStart(tx, person, project, movement, chargedTo(project.tax_kind, valueOf(cost, count)), `Cargó a la obra ${measure(count, asked.unit)} de ${asked.name} que ya había en ${place.name}.`);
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
