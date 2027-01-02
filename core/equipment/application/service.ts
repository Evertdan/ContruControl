import { z } from 'zod';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { authorizeExpense, expenseFields, lockExpenses } from '@/core/finance/application/expenses';
import { AppError } from '@/core/shared/errors';
import { meterOf } from '@/core/shared/measure';
import { dec, decimalText } from '@/core/shared/money';
import { authorize } from '@/core/shared/permissions';
import { recordChange } from '@/db/activity';
import { database, type Database } from '@/db/client';
import { addService, expenseOf, findEvent, hasCriticalFailure, isSamePayment, setStatus } from '@/db/equipment-events';
import { withOrganization } from '@/db/tenant';
import { companyDays } from '@/db/transactions';
import { optional, readFields, text } from '@/lib/server/fields';
import { addCost } from './add-cost';
import { amount, detailOf } from './equipment';
import { placeOn, reachEquipment } from './failures';

const invalid = 'Revisa los datos del servicio.';
const wrong = (field: string, message: string) => new AppError('VALIDATION_FAILED', invalid, { [field]: message });
const uuid = z.uuid().toLowerCase();
const meter = (message: string) => amount(2, 100_000_000, message);
const service = z.strictObject({
  id: uuid, type: z.literal('maintenance'), service_type: z.enum(['preventive', 'repair'], 'Elige si fue preventivo o una reparación.'), description: text(500).min(3, 'Escribe qué se hizo, en al menos 3 letras.'),
  meter_value: meter('Escribe lo que marca el contador.'), /** Without it, the next one comes after the usual interval. */ next_meter: optional(meter('Escribe cuándo toca el siguiente.')).default(null),
  occurred_on: expenseFields.shape.occurred_on, total_cents: z.int('Escribe el costo, o 0 si no hubo.').min(0, 'Escribe un costo de cero o más.').default(0),
  has_invoice: z.boolean().default(false), payment_method: expenseFields.shape.payment_method.optional(), project_id: uuid.nullable().optional(), budget_category_id: uuid.nullable().default(null),
});

/** Registers a service that is done: the next one is counted from here. Its cost is one expense, with the limits of any other. */
export async function registerService(person: AuthContext, equipmentId: string, input: unknown, db: Database = database()) {
  authorize(person, 'equipment.write');
  const { type: _, next_meter, total_cents, has_invoice, payment_method, budget_category_id, project_id: said, ...asked } = readFields(service, input, invalid);
  if (total_cents > 0 && !payment_method) throw wrong('payment_method', 'Elige la forma de pago.');
  if (next_meter && dec(next_meter) <= dec(asked.meter_value)) throw wrong('next_meter', 'Debe ser después de lo que marca hoy.');
  const { organizationId, userId } = person;
  return withOrganization(db, organizationId, async (tx) => {
    const projectId = said === undefined ? await placeOn(tx, person, equipmentId, asked.occurred_on) : said;
    if (total_cents > 0) authorizeExpense(person, 'expense.create', projectId);
    const project = total_cents > 0 ? await lockExpenses(tx, organizationId, userId, projectId) : undefined;
    const one = await reachEquipment(tx, person, 'equipment.write', equipmentId, true);
    const before = await findEvent(tx, asked.id);
    const answer = async (created: boolean) => ({ record: { ...(await detailOf(tx, person, one.id)), expense: await expenseOf(tx, asked.id) }, created });
    const taken = () => new AppError('IDEMPOTENCY_CONFLICT', 'Ese servicio ya se guardó con otros datos.');
    if (before) {
      const isSame = before.type === 'maintenance' && before.created_by === userId && before.equipment_id === one.id && before.cost_cents === total_cents && (said === undefined || before.project_id === said)
        && (['service_type', 'description', 'meter_value', 'occurred_on'] as const).every((name) => before[name] === asked[name]) && before.next_meter === next_meter && (await isSamePayment(tx, before.id, { payment_method, has_invoice, budget_category_id }));
      if (!isSame) throw taken();
      return answer(false);
    }
    if (asked.occurred_on > (await companyDays(tx, organizationId, null)).today) throw wrong('occurred_on', 'La fecha no puede ser futura.');
    if (dec(asked.meter_value) < dec(one.meter_value)) throw wrong('meter_value', `El contador ya marcaba ${meterOf(one.meter_value, one)}.`);
    const interval = next_meter ? decimalText(dec(next_meter) - dec(asked.meter_value)) : one.maintenance_interval;
    if (!(await addService(tx, person, { ...asked, next_meter, cost_cents: total_cents, equipment_id: one.id, project_id: projectId }, interval))) throw taken();
    if (one.status === 'maintenance' && !(await hasCriticalFailure(tx, one.id))) await setStatus(tx, one.id, 'active');
    if (total_cents > 0) await addCost(tx, person, {
      id: crypto.randomUUID(), type: 'expense', category: 'tools', description: `Servicio de ${one.name}: ${asked.description}`.slice(0, 500), occurred_on: asked.occurred_on, total_cents, has_invoice, payment_method: payment_method!, project_id: projectId, budget_category_id,
    }, project, { source_type: 'equipment_event', source_id: asked.id });
    await recordChange(tx, { organizationId, userId, projectId: one.project_id ?? undefined, action: 'equipment.write', entityType: 'equipment', entityId: one.id, summary: `Registró un servicio de ${one.name}: ${asked.description}` });
    return answer(true);
  });
}
