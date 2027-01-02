import { z } from 'zod';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { authorizeExpense, expenseFields, lockExpenses } from '@/core/finance/application/expenses';
import { AppError } from '@/core/shared/errors';
import { meterOf } from '@/core/shared/measure';
import { dec } from '@/core/shared/money';
import { authorize } from '@/core/shared/permissions';
import { recordChange } from '@/db/activity';
import { database, type Database } from '@/db/client';
import { newEquipment, type Equipment } from '@/db/equipment';
import { addFailure, endFailure, expenseOf, findEvent, findFailure, findRepairExpense, hasCriticalFailure, placesOn, setMeter, setStatus } from '@/db/equipment-events';
import { linkPhoto } from '@/db/files';
import { findRecord } from '@/db/records';
import { withOrganization, type Transaction } from '@/db/tenant';
import { companyDays } from '@/db/transactions';
import { optional, readFields, text } from '@/lib/server/fields';
import { addCost } from './add-cost';
import { amount, detailOf } from './equipment';

const uuid = z.uuid().toLowerCase();
const failure = z.strictObject({
  id: uuid, type: z.literal('failure', 'Elige qué vas a registrar.'), failure_type: z.enum(['mechanical', 'electrical', 'hydraulic', 'other'], 'Elige el tipo de falla.'),
  severity: z.enum(['minor', 'medium', 'critical'], 'Indica si puede seguir trabajando.'), description: text(500).min(3, 'Escribe qué pasa, en al menos 3 letras.'),
  occurred_on: z.iso.date('Elige la fecha.').refine((day) => day >= '2000-01-01', 'Revisa la fecha.'),
});
const repair = z.strictObject({
  resolution: text(500).min(3, 'Escribe qué se reparó, en al menos 3 letras.'), total_cents: z.int('Escribe el costo, o 0 si no hubo.').min(0, 'Escribe un costo de cero o más.').default(0),
  meter_value: optional(amount(2, 100_000_000, 'Escribe lo que marca el contador.')).default(null),
  // Only with a cost. Without a project of its own, the expense goes to the one where it failed.
  has_invoice: z.boolean().default(false), payment_method: expenseFields.shape.payment_method.optional(), occurred_on: expenseFields.shape.occurred_on.optional(), project_id: uuid.nullable().optional(), budget_category_id: uuid.nullable().default(null),
});

/** One in a project of others does not exist for this person, except for what happened on a `day` when it was in theirs. */
export async function reachEquipment(tx: Transaction, person: AuthContext, action: 'equipment.use' | 'equipment.write', id: string, lock = false, day?: string): Promise<Equipment> {
  const one = (await findRecord(tx, newEquipment, id, lock)) as Equipment;
  const isTheirs = (project: string | null) => project !== null && person.projectIds.includes(project);
  if (authorize(person, action) !== 'organization' && !isTheirs(one.project_id) && !(day && (await placesOn(tx, one.id, day)).some(isTheirs))) throw new AppError('NOT_FOUND', newEquipment.messages.missing);
  if (one.archived_at) throw new AppError('INVALID_TRANSITION', 'Este equipo está archivado.');
  return one;
}

/** The project of what happened on a day: the one that was `said`, or where the machine was then, which may not be where it is when a phone gets its signal back. */
export async function placeOn(tx: Transaction, person: AuthContext, id: string, day: string, said?: string | null): Promise<string | null> {
  const { project_id: now } = await reachEquipment(tx, person, 'equipment.use', id, false, day);
  const isWide = authorize(person, 'equipment.use') === 'organization';
  const all = await placesOn(tx, id, day);
  const places = all.filter((one) => isWide || (one && person.projectIds.includes(one)));
  // Its project now must not carry what happened in another one.
  if (all.length && !places.length) throw new AppError('VALIDATION_FAILED', 'Revisa la fecha.', { occurred_on: 'Ese día el equipo no estaba en tu obra.' });
  if (said !== undefined) return said;
  return places.length === 0 || places.includes(now) ? now : places[0]!;
}

/** What is answered to who registered something: without the details of one that already is in a project of others. */
export async function answerOf(tx: Transaction, person: AuthContext, { id, project_id }: Equipment) {
  return authorize(person, 'equipment.use') === 'organization' || (project_id && person.projectIds.includes(project_id)) ? detailOf(tx, person, id) : { id };
}

/** Reports a failure. Only a critical one stops the equipment. */
export async function reportFailure(person: AuthContext, equipmentId: string, input: unknown, db: Database = database()) {
  authorize(person, 'equipment.use');
  const { type: _, ...asked } = readFields(failure, input, 'Revisa los datos de la falla.');
  const { organizationId, userId } = person;
  return withOrganization(db, organizationId, async (tx) => {
    const one = await reachEquipment(tx, person, 'equipment.use', equipmentId, true, asked.occurred_on);
    const before = await findFailure(tx, asked.id);
    const taken = () => new AppError('IDEMPOTENCY_CONFLICT', 'Esa falla ya se guardó con otros datos.');
    if (before) {
      if (before.created_by !== userId || before.equipment_id !== one.id || (Object.keys(asked) as (keyof typeof asked)[]).some((name) => before[name] !== asked[name])) throw taken();
      return { record: await answerOf(tx, person, one), created: false };
    }
    if (asked.occurred_on > (await companyDays(tx, organizationId, null)).today) throw new AppError('VALIDATION_FAILED', 'Revisa los datos de la falla.', { occurred_on: 'La fecha no puede ser futura.' });
    const place = await placeOn(tx, person, one.id, asked.occurred_on);
    if (!(await addFailure(tx, person, { ...asked, equipment_id: one.id, project_id: place }))) throw taken();
    const stops = asked.severity === 'critical' && one.status === 'active';
    if (stops) await setStatus(tx, one.id, 'failure');
    // Whoever has it now must know it too.
    for (const projectId of new Set([place, one.project_id])) await recordChange(tx, { organizationId, userId, ...(projectId && { projectId }), action: 'equipment.use', entityType: 'equipment', entityId: one.id, summary: `Reportó una falla${stops ? ' que detiene' : ' en'} ${one.name}: ${asked.description}` });
    return { record: await answerOf(tx, person, one), created: true };
  });
}

/** Marks a failure as repaired. Its cost is one expense, with the limits of any other. */
export async function resolveFailure(person: AuthContext, equipmentId: string, failureId: string, input: unknown, db: Database = database()) {
  authorize(person, 'equipment.write');
  const invalid = 'Revisa los datos de la reparación.';
  const wrong = (field: string, message: string) => new AppError('VALIDATION_FAILED', invalid, { [field]: message });
  const { resolution, meter_value, total_cents, payment_method, ...asked } = readFields(repair, input, invalid);
  if (total_cents > 0 && !payment_method) throw wrong('payment_method', 'Elige la forma de pago.');
  const { organizationId, userId } = person;
  return withOrganization(db, organizationId, async (tx) => {
    const found = async () => {
      const event = uuid.safeParse(failureId).success ? await findFailure(tx, failureId) : undefined;
      if (event?.equipment_id !== equipmentId.toLowerCase()) throw new AppError('NOT_FOUND', 'No encontramos esta falla.');
      return event;
    };
    const projectId = asked.project_id === undefined ? (await found()).project_id : asked.project_id;
    if (total_cents > 0) authorizeExpense(person, 'expense.create', projectId);
    // The project goes before the equipment, as in everything that costs money.
    const project = total_cents > 0 ? await lockExpenses(tx, organizationId, userId, projectId) : undefined;
    const one = await reachEquipment(tx, person, 'equipment.write', equipmentId, true);
    const event = await found();
    if (event.resolution !== null) {
      const saved = await findRepairExpense(tx, event.id);
      const isSame = event.resolution === resolution && event.cost_cents === total_cents && event.meter_value === meter_value
        && (!saved || (saved.payment_method === payment_method && saved.has_invoice === asked.has_invoice && saved.project_id === projectId && saved.budget_category_id === asked.budget_category_id && (!asked.occurred_on || saved.occurred_on === asked.occurred_on)));
      if (isSame) return { ...(await detailOf(tx, person, one.id)), expense: await expenseOf(tx, event.id) };
      throw new AppError('INVALID_TRANSITION', 'Esta falla ya se marcó como reparada.');
    }
    if (meter_value && dec(meter_value) < dec(one.meter_value)) throw wrong('meter_value', `El contador ya marcaba ${meterOf(one.meter_value, one)}.`);
    await endFailure(tx, event.id, { resolution, cost_cents: total_cents, meter_value });
    if (meter_value) await setMeter(tx, one.id, meter_value);
    if (one.status === 'failure' && !(await hasCriticalFailure(tx, one.id))) await setStatus(tx, one.id, 'active');
    if (total_cents > 0) await addCost(tx, person, {
      id: crypto.randomUUID(), type: 'expense', total_cents, has_invoice: asked.has_invoice, category: 'tools', payment_method: payment_method!, description: `Reparación de ${one.name}: ${resolution}`.slice(0, 500),
      occurred_on: asked.occurred_on ?? (await companyDays(tx, organizationId, null)).today, project_id: projectId, budget_category_id: asked.budget_category_id,
    }, project, { source_type: 'equipment_event', source_id: event.id });
    await recordChange(tx, { organizationId, userId, projectId: one.project_id ?? undefined, action: 'equipment.write', entityType: 'equipment', entityId: one.id, summary: `Marcó como reparada la falla de ${one.name}: ${resolution}` });
    // The invoice is uploaded as the receipt of this expense.
    return { ...(await detailOf(tx, person, one.id)), expense: await expenseOf(tx, event.id) };
  });
}

/** Links a photo that is being uploaded: of a failure or of the meter. Whoever captured it can add it even if the machine is elsewhere now. */
export async function addEventPhoto(tx: Transaction, person: AuthContext, fileId: string, eventId: string): Promise<void> {
  authorize(person, 'equipment.use');
  const { organizationId, userId } = person;
  const event = await findEvent(tx, eventId);
  if (!event) throw new AppError('NOT_FOUND', 'No encontramos este registro.');
  if (event.created_by !== userId) await reachEquipment(tx, person, 'equipment.use', event.equipment_id);
  if (!(await linkPhoto(tx, { id: fileId, organizationId, createdBy: userId }, { type: 'equipment_event', id: event.id }, {}))) return;
  const { name, project_id } = (await findRecord(tx, newEquipment, event.equipment_id)) as Equipment;
  await recordChange(tx, { organizationId, userId, projectId: project_id ?? undefined, action: 'equipment.use', entityType: 'equipment', entityId: event.equipment_id, summary: `Agregó una foto ${event.type === 'failure' ? 'de la falla' : 'del contador'} de ${name}.` });
}
