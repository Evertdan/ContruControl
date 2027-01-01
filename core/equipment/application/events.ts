import { z } from 'zod';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { addExpense, authorizeExpense, checkBudgetCategory, expenseFields, lockExpenses } from '@/core/finance/application/expenses';
import { AppError } from '@/core/shared/errors';
import { meterOf } from '@/core/shared/measure';
import { dec, decimalText, hourlyCost, usageCharge } from '@/core/shared/money';
import { authorize, authorizeProject, permissions } from '@/core/shared/permissions';
import { recordChange } from '@/db/activity';
import { database, type Database } from '@/db/client';
import type { Equipment } from '@/db/equipment';
import { addFuel, addUse, findEvent, isSamePayment, placesOn, setMeter } from '@/db/equipment-events';
import { findProject } from '@/db/projects';
import { withOrganization, type Transaction } from '@/db/tenant';
import { companyDays } from '@/db/transactions';
import { optional, readFields } from '@/lib/server/fields';
import { assignEquipment } from './assign';
import { amount } from './equipment';
import { answerOf, placeOn, reachEquipment, reportFailure } from './failures';
import { registerService } from './service';

const invalid = 'Revisa los datos del uso.';
const wrong = (field: string, message: string) => new AppError('VALIDATION_FAILED', invalid, { [field]: message });
const uuid = z.uuid().toLowerCase();
const meter = (message: string) => amount(2, 100_000_000, message);
const day = z.iso.date('Elige la fecha.').refine((one) => one >= '2000-01-01', 'Revisa la fecha.');
const use = z.strictObject({
  id: uuid, type: z.literal('usage'), meter_start: meter('Escribe lo que marcaba al empezar.'), meter_value: meter('Escribe lo que marca ahora.'),
  // One that counts hours already says them.
  hours: optional(amount(2, 100_000, 'Escribe cuántas horas trabajó.')).default(null), occurred_on: day,
  project_id: uuid.nullable().optional(), budget_category_id: uuid.nullable().default(null),
});
const load = z.strictObject({
  id: uuid, type: z.literal('fuel'), liters: amount(3, 1_000_000, 'Escribe cuántos litros.').refine((value) => value !== '0', 'Escribe cuántos litros.'), total_cents: expenseFields.shape.total_cents,
  payment_method: expenseFields.shape.payment_method, has_invoice: z.boolean().default(false), meter_value: optional(meter('Escribe lo que marca el contador.')).default(null),
  occurred_on: day, project_id: uuid.nullable().optional(), budget_category_id: uuid.nullable().default(null),
});

/** Registers what happened to a machine. */
export async function registerEvent(person: AuthContext, equipmentId: string, input: unknown, db: Database = database()) {
  const kind = String((input as { type?: unknown } | null)?.type);
  if (kind === 'assignment') return assignEquipment(person, equipmentId, input, db);
  if (kind === 'maintenance') return registerService(person, equipmentId, input, db);
  authorize(person, 'equipment.use');
  const register = kind === 'usage' ? registerUse : kind === 'fuel' ? registerFuel : reportFailure;
  return register(person, equipmentId, input, db);
}

/** One that a phone captured without a signal. */
export async function registerCaptured(person: AuthContext, { equipment_id, ...asked }: Record<string, unknown> & { id: string }, db: Database) {
  if (asked.type === 'assignment') throw wrong('type', 'Asignar un equipo necesita conexión.');
  if (asked.type === 'maintenance') throw wrong('type', 'Registrar un servicio necesita conexión.');
  await registerEvent(person, String(equipment_id), asked, db);
  return { id: asked.id };
}

/** Where it worked: the project that was said, or the one where it was that day. It is locked before the machine, as in everything that costs money. */
async function lockPlace(tx: Transaction, person: AuthContext, equipmentId: string, day: string, said: string | null | undefined) {
  const projectId = await placeOn(tx, person, equipmentId, day, said);
  if (!projectId) return undefined;
  authorizeProject(person, 'equipment.use', projectId);
  return findProject(tx, projectId, true);
}

/** Whether it was in some project all that day. */
async function hadProject(tx: Transaction, { id, project_id }: Equipment, day: string): Promise<boolean> {
  const places = await placesOn(tx, id, day);
  return places.length > 0 ? !places.includes(null) : project_id !== null;
}

/** Nothing happens tomorrow, nor in a project after the day it stopped. */
async function checkDay(tx: Transaction, organizationId: string, day: string, project: Awaited<ReturnType<typeof lockPlace>>) {
  const { today, stopped } = await companyDays(tx, organizationId, project?.status_changed_at ?? null);
  if (day > today) throw wrong('occurred_on', 'La fecha no puede ser futura.');
  if (project && project.status !== 'active' && (!stopped || day > stopped)) throw new AppError('INVALID_TRANSITION', 'Esta obra está detenida. Solo acepta registros hasta el día en que se detuvo.');
}

/** The hours of this work. The meter never goes back, not even with captures that arrive late. */
function hoursOf(one: Equipment, { meter_start, meter_value, hours }: Pick<z.infer<typeof use>, 'meter_start' | 'meter_value' | 'hours'>): string {
  if (dec(meter_start) < dec(one.meter_value)) throw wrong('meter_start', `El contador ya marcaba ${meterOf(one.meter_value, one)}.`);
  if (dec(meter_value) <= dec(meter_start)) throw wrong('meter_value', 'Debe marcar más que al empezar.');
  if (one.meter_unit === 'hours') {
    const worked = dec(meter_value) - dec(meter_start);
    if (worked > dec('100000')) throw wrong('meter_value', 'Revisa el contador: son demasiadas horas.');
    if (hours && dec(hours) !== worked) throw wrong('hours', 'No coincide con lo que avanzó el contador.');
    return decimalText(worked);
  }
  if (!hours || dec(hours) === 0n) throw wrong('hours', 'Escribe cuántas horas trabajó.');
  return hours;
}

/** Hours of work. The project pays only the base of one that belongs to the company: its operator and its fuel arrive by payroll and expenses. */
async function registerUse(person: AuthContext, equipmentId: string, input: unknown, db: Database) {
  const { type: _, meter_start, hours: said, ...asked } = readFields(use, input, invalid);
  const { organizationId, userId } = person;
  return withOrganization(db, organizationId, async (tx) => {
    const project = await lockPlace(tx, person, equipmentId, asked.occurred_on, asked.project_id);
    const one = await reachEquipment(tx, person, 'equipment.use', equipmentId, true, asked.occurred_on);
    const before = await findEvent(tx, asked.id);
    const taken = () => new AppError('IDEMPOTENCY_CONFLICT', 'Ese uso ya se guardó con otros datos.');
    if (before) {
      const isSame = before.type === 'usage' && before.created_by === userId && before.equipment_id === one.id && (asked.project_id === undefined || before.project_id === asked.project_id)
        && (['occurred_on', 'meter_value', 'budget_category_id'] as const).every((name) => before[name] === asked[name]) && before.hours === (one.meter_unit === 'hours' ? decimalText(dec(asked.meter_value) - dec(meter_start)) : said);
      if (!isSame) throw taken();
      return { record: await answerOf(tx, person, one), created: false };
    }
    if (asked.project_id === null && !permissions['equipment.use_without_project'][person.role] && (await hadProject(tx, one, asked.occurred_on))) throw new AppError('VALIDATION_FAILED', 'Este equipo está asignado a una obra. Solo un Admin registra su uso sin obra.', { project_id: 'Elige la obra donde trabajó.' });
    await checkDay(tx, organizationId, asked.occurred_on, project);
    const hours = hoursOf(one, { meter_start, meter_value: asked.meter_value, hours: said });
    await checkBudgetCategory(tx, { project_id: project?.id ?? null, budget_category_id: asked.budget_category_id });
    const { base } = hourlyCost({ monthlyCost: BigInt(one.monthly_cost_cents), monthlyHours: one.monthly_hours, litersPerHour: '0', fuelPrice: 0n, wage: 0n, workHours: '0' });
    if (!(await addUse(tx, person, { ...asked, hours, equipment_id: one.id, project_id: project?.id ?? null }, usageCharge({ ownership: one.ownership, base }, hours)))) throw taken();
    await setMeter(tx, one.id, asked.meter_value);
    await recordChange(tx, { organizationId, userId, projectId: project?.id, action: 'equipment.use', entityType: 'equipment', entityId: one.id, summary: `Registró ${hours} horas de uso de ${one.name}.` });
    return { record: await answerOf(tx, person, one), created: true };
  });
}

/** A load of fuel is one expense, with the limits of any other. The project is not charged for it again when the machine works. */
async function registerFuel(person: AuthContext, equipmentId: string, input: unknown, db: Database) {
  const { type: _, total_cents, payment_method, has_invoice, ...asked } = readFields(load, input, 'Revisa los datos de la carga.');
  const { organizationId, userId } = person;
  return withOrganization(db, organizationId, async (tx) => {
    const projectId = await placeOn(tx, person, equipmentId, asked.occurred_on, asked.project_id);
    authorizeExpense(person, 'expense.create', projectId);
    const project = await lockExpenses(tx, organizationId, userId, projectId);
    const one = await reachEquipment(tx, person, 'equipment.use', equipmentId, true, asked.occurred_on);
    const before = await findEvent(tx, asked.id);
    const taken = () => new AppError('IDEMPOTENCY_CONFLICT', 'Esa carga ya se guardó con otros datos.');
    if (before) {
      const isSame = before.type === 'fuel' && before.created_by === userId && before.equipment_id === one.id && (asked.project_id === undefined || before.project_id === asked.project_id) && before.cost_cents === total_cents
        && (['occurred_on', 'liters', 'meter_value', 'budget_category_id'] as const).every((name) => before[name] === asked[name]) && (await isSamePayment(tx, before.id, { payment_method, has_invoice, budget_category_id: asked.budget_category_id }));
      if (!isSame) throw taken();
      return { record: await answerOf(tx, person, one), created: false };
    }
    if (asked.meter_value && dec(asked.meter_value) < dec(one.meter_value)) throw new AppError('VALIDATION_FAILED', 'Revisa los datos de la carga.', { meter_value: `El contador ya marcaba ${meterOf(one.meter_value, one)}.` });
    // The expense checks its day, its project and its budget line.
    await addExpense(tx, person, {
      id: crypto.randomUUID(), type: 'expense', category: 'fuel', description: `Combustible de ${one.name}: ${asked.liters} L`, occurred_on: asked.occurred_on, total_cents, payment_method, has_invoice, project_id: projectId, budget_category_id: asked.budget_category_id,
    }, project, { source_type: 'equipment_event', source_id: asked.id }, true);
    if (!(await addFuel(tx, person, { ...asked, cost_cents: total_cents, equipment_id: one.id, project_id: projectId }))) throw taken();
    if (asked.meter_value) await setMeter(tx, one.id, asked.meter_value);
    await recordChange(tx, { organizationId, userId, projectId: projectId ?? undefined, action: 'equipment.use', entityType: 'equipment', entityId: one.id, summary: `Cargó ${asked.liters} litros a ${one.name}.` });
    return { record: await answerOf(tx, person, one), created: true };
  });
}
