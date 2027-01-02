import { z } from 'zod';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { AppError } from '@/core/shared/errors';
import { hourlyCost } from '@/core/shared/money';
import { authorize, permissions } from '@/core/shared/permissions';
import { recordChange } from '@/db/activity';
import { database, type Database } from '@/db/client';
import { employees } from '@/db/employees';
import { addAssignment, countFleet, equipment, listEquipment, newEquipment, type Equipment, type ListedEquipment } from '@/db/equipment';
import { filesOf, linkPhoto, unlinkPhoto } from '@/db/files';
import { findProject } from '@/db/projects';
import { archiveRecord, createRecord, editRecord, findRecord, findRecords } from '@/db/records';
import { withOrganization, type Transaction } from '@/db/tenant';
import { companyDays } from '@/db/transactions';
import { decimal, readFields, requiredText, text } from '@/lib/server/fields';
import { readPage, toPage } from '@/lib/server/page';

const invalid = 'Revisa los datos del equipo.';
const wrong = (field: string, message: string) => new AppError('VALIDATION_FAILED', invalid, { [field]: message });
const uuid = z.uuid().toLowerCase();
const cents = (message: string) => z.int(message).min(0, 'Escribe un monto de cero o más.').max(100_000_000_00, 'Revisa el monto: es demasiado grande.');
/** `max` is what its column admits. */
export const amount = (decimals: number, max: number, message: string) => decimal(decimals, message).refine((value) => Number(value) <= max, 'Revisa este dato: es demasiado grande.');
const fields = {
  name: requiredText(200), ownership: z.enum(['owned', 'rented'], 'Elige si es propio o rentado.'),
  monthly_cost_cents: cents('Escribe el costo al mes.'), monthly_hours: amount(2, 744, 'Escribe las horas al mes, o 0 si no las sabes.'),
  maintenance_interval: amount(2, 1_000_000, 'Escribe cada cuánto lleva servicio.').refine((value) => value !== '0', 'Escribe cada cuánto lleva servicio.'),
  fuel_liters_per_hour: amount(3, 10_000, 'Escribe los litros por hora, o 0 si no usa.'), fuel_price_cents: cents('Escribe el precio por litro, o 0 si no usa.'), operator_employee_id: uuid.nullable(),
};
const kind = z.enum(['machinery', 'vehicle'], 'Elige si es maquinaria o vehículo.');
const first = z.strictObject({ id: uuid, ...fields, kind: kind.optional(), meter_unit: z.enum(['hours', 'km'], 'Elige si se mide en horas o kilómetros.'), meter_value: amount(2, 100_000_000, 'Escribe lo que marca el contador.'), project_id: uuid.nullable().default(null) });
const changes = z.strictObject({ version: z.int().positive(), ...fields, kind });
const removal = z.strictObject({ removed_photo_id: uuid });
const filters = z.object({ q: text(100).default(''), status: z.enum(['active', 'failure', 'maintenance', 'inactive', 'in_transit']).optional(), project_id: uuid.optional(), archived: z.stringbool().default(false) });

const reachOf = (person: AuthContext) => (authorize(person, 'equipment.read') === 'organization' ? undefined : person.projectIds);
const number = (value: bigint | null) => (value === null ? null : Number(value));

/** The complete cost of an hour, to quote with it. Without hours in a month there is no cost, which is not zero. */
function shown(person: AuthContext, { wage_cents, work_hours, monthly_cost_cents, fuel_price_cents, ...one }: ListedEquipment) {
  if (!permissions['equipment.read_costs'][person.role]) return one;
  const { base, operator, fuel, total } = hourlyCost({ monthlyCost: BigInt(monthly_cost_cents), monthlyHours: one.monthly_hours, litersPerHour: one.fuel_liters_per_hour, fuelPrice: BigInt(fuel_price_cents), wage: BigInt(wage_cents), workHours: work_hours });
  return { ...one, monthly_cost_cents, fuel_price_cents, hourly_cost: { base_cents: number(base), operator_cents: number(operator), fuel_cents: Number(fuel), total_cents: number(total) } };
}

export async function detailOf(tx: Transaction, person: AuthContext, id: string) {
  const [one] = await listEquipment(tx, { limit: 1 }, { id, archived: false, q: '', projectIds: reachOf(person) });
  if (!one) throw new AppError('NOT_FOUND', equipment.messages.missing);
  const failures = [];
  for (const failure of one.failures) failures.push({ ...failure, photos: await filesOf(tx, 'equipment_event', failure.id) });
  return { ...shown(person, one), photos: await filesOf(tx, 'equipment', one.id), failures };
}

/** The ones of these projects among these, for the phone: a manager sees every machine, but captures only in their projects. */
export const readFleet = async (tx: Transaction, person: AuthContext, ids: string[], projectIds: string[] | undefined) =>
  ids.length === 0 ? [] : (await listEquipment(tx, { limit: ids.length }, { ids, archived: false, q: '', projectIds })).map((one) => shown(person, one));

/** Whoever drove it before may no longer work here; a new one does. */
async function checkOperator(tx: Transaction, id: string | null, before: string | null = null) {
  if (!id || id === before) return;
  const [one] = (await findRecords(tx, employees, [id])) as unknown as { status: string }[];
  if (!one || one.status === 'terminated') throw wrong('operator_employee_id', 'Elige a alguien que trabaje en la empresa.');
}

/** Registers a machine or a vehicle. Its next service is counted from what its meter shows now. */
export async function createEquipment(person: AuthContext, input: unknown, db: Database = database()) {
  authorize(person, 'equipment.write');
  const { id, kind: said, ...asked } = readFields(first, input, invalid);
  const { project_id, meter_value } = asked;
  return withOrganization(db, person.organizationId, async (tx) => {
    const one = { ...asked, kind: said ?? (asked.meter_unit === 'km' ? 'vehicle' : 'machinery'), last_maintenance_meter: meter_value } as const;
    const isNew = !(await findRecords(tx, equipment, [id])).length;
    if (isNew) await checkOperator(tx, asked.operator_employee_id);
    if (isNew && project_id && (await findProject(tx, project_id)).status !== 'active') throw new AppError('INVALID_TRANSITION', 'Esa obra está detenida. Elige otra.');
    const { created } = await createRecord(tx, newEquipment, { ...person, ...(project_id && { projectId: project_id }) }, id, one, `Agregó el equipo ${asked.name}.`);
    if (created) await addAssignment(tx, person, { equipment_id: id, project_id, day: (await companyDays(tx, person.organizationId, null)).today, meter_value });
    return { record: await detailOf(tx, person, id), created };
  });
}

/** The list, with how many there are in each state. */
export async function getFleet(person: AuthContext, query: URLSearchParams, db: Database = database()) {
  const projectIds = reachOf(person);
  const page = readPage(query);
  const filter = readFields(filters, Object.fromEntries(query), 'No pudimos leer esta lista. Vuelve a abrirla.');
  return withOrganization(db, person.organizationId, async (tx) => {
    const { data, next_cursor } = toPage(await listEquipment(tx, page, { ...filter, projectIds }), page, ({ name }) => name);
    return { data: data.map((one) => shown(person, one)), next_cursor, totals: await countFleet(tx, { projectIds, project_id: filter.project_id }) };
  });
}

export async function getEquipment(person: AuthContext, id: string, db: Database = database()) {
  authorize(person, 'equipment.read');
  return withOrganization(db, person.organizationId, async (tx) => detailOf(tx, person, (await findRecord(tx, equipment, id)).id));
}

const photoChanged = (tx: Transaction, { organizationId, userId }: AuthContext, { id, name, project_id, archived_at }: Equipment, photoId: string, isNew: boolean) => {
  if (archived_at) throw new AppError('INVALID_TRANSITION', 'Este equipo está archivado.');
  return recordChange(tx, { organizationId, userId, projectId: project_id ?? undefined, action: 'equipment.write', entityType: 'equipment', entityId: id, summary: `${isNew ? 'Agregó' : 'Quitó'} una foto de ${name}.`, [isNew ? 'after' : 'before']: { photo_id: photoId } });
};

/** Links a photo that is being uploaded. */
export async function addEquipmentPhoto(tx: Transaction, person: AuthContext, fileId: string, equipmentId: string): Promise<void> {
  authorize(person, 'equipment.write');
  const one = (await findRecord(tx, newEquipment, equipmentId, true)) as Equipment; // locked: it may be being archived
  if (await linkPhoto(tx, { id: fileId, organizationId: person.organizationId, createdBy: person.userId }, { type: 'equipment', id: one.id }, {})) await photoChanged(tx, person, one, fileId, true);
}

/** Its meter, its place and its state are not edited: each one changes with what happens to it. Its photos are removed one by one; once removed, asking again changes nothing. */
export async function editEquipment(person: AuthContext, id: string, input: unknown, db: Database = database()) {
  authorize(person, 'equipment.write');
  const { data: photo } = removal.safeParse(input);
  if (photo) return withOrganization(db, person.organizationId, async (tx) => {
    const one = (await findRecord(tx, newEquipment, id, true)) as Equipment;
    if (await unlinkPhoto(tx, photo.removed_photo_id, { type: 'equipment', id: one.id })) await photoChanged(tx, person, one, photo.removed_photo_id, false);
    return detailOf(tx, person, one.id);
  });
  const { version, ...asked } = readFields(changes, input, invalid);
  return withOrganization(db, person.organizationId, async (tx) => {
    const before = await findRecord(tx, newEquipment, id, true);
    await checkOperator(tx, asked.operator_employee_id, before.operator_employee_id);
    await editRecord(tx, equipment, { ...person, ...(before.project_id && { projectId: before.project_id }) }, id, version, asked, `Editó el equipo ${asked.name}.`);
    return detailOf(tx, person, before.id);
  });
}

/** An archived one keeps its history and is no longer offered. */
export async function archiveEquipment(person: AuthContext, id: string, archived: boolean, db: Database = database()) {
  authorize(person, 'equipment.write');
  return withOrganization(db, person.organizationId, async (tx) => detailOf(tx, person, (await archiveRecord(tx, equipment, person, id, archived, ({ name }) => `el equipo ${name}`)).id));
}
