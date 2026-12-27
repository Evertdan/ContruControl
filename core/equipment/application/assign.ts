import { z } from 'zod';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { AppError } from '@/core/shared/errors';
import { authorize } from '@/core/shared/permissions';
import { recordChange } from '@/db/activity';
import { database, type Database } from '@/db/client';
import { addAssignment, newEquipment, placeAt, type Equipment } from '@/db/equipment';
import { findEvent, hasCriticalFailure, setStatus } from '@/db/equipment-events';
import { findProject } from '@/db/projects';
import { withOrganization, type Transaction } from '@/db/tenant';
import { companyDays } from '@/db/transactions';
import { readFields, text } from '@/lib/server/fields';
import { canPass, statusNames, type Status } from '../domain/status';
import { detailOf } from './equipment';
import { reachEquipment } from './failures';

const invalid = 'Revisa los datos de la asignación.';
const wrong = (field: string, message: string) => new AppError('VALIDATION_FAILED', invalid, { [field]: message });
const uuid = z.uuid().toLowerCase();
const day = z.iso.date('Elige la fecha.').refine((one) => one >= '2000-01-01', 'Revisa la fecha.');
const version = z.int('Vuelve a abrir el equipo.').positive();
const assignment = z.strictObject({ id: uuid, type: z.literal('assignment'), version, project_id: uuid.nullable(), occurred_on: day, until_on: day.nullable().default(null) });
const change = z.strictObject({ version, status: z.enum(['active', 'failure', 'maintenance', 'inactive', 'in_transit'], 'Elige el estado.'), reason: text(500).min(3, 'Escribe el motivo, en al menos 3 letras.') });

async function checkVersion(tx: Transaction, person: AuthContext, one: Equipment, seen: number) {
  if (one.version !== seen) throw new AppError('VERSION_CONFLICT', newEquipment.messages.changed, undefined, await detailOf(tx, person, one.id));
}

/** Takes a machine to a project, or back to the company. It leaves the one where it was, so it is never in two. */
export async function assignEquipment(person: AuthContext, equipmentId: string, input: unknown, db: Database = database()) {
  authorize(person, 'equipment.write');
  const { version: seen, ...asked } = readFields(assignment, input, invalid);
  if (asked.until_on && asked.until_on < asked.occurred_on) throw wrong('until_on', 'No puede terminar antes de empezar.');
  const { organizationId, userId } = person;
  return withOrganization(db, organizationId, async (tx) => {
    // The project goes first, so that it does not stop in the meantime.
    const project = asked.project_id ? await findProject(tx, asked.project_id, true) : undefined;
    const one = await reachEquipment(tx, person, 'equipment.write', equipmentId, true);
    const before = await findEvent(tx, asked.id);
    const taken = () => new AppError('IDEMPOTENCY_CONFLICT', 'Esa asignación ya se guardó con otros datos.');
    if (before) {
      const isSame = before.type === 'assignment' && before.created_by === userId && before.equipment_id === one.id && (['project_id', 'occurred_on', 'until_on'] as const).every((name) => before[name] === asked[name]);
      if (!isSame) throw taken();
      return { record: await detailOf(tx, person, one.id), created: false };
    }
    await checkVersion(tx, person, one, seen);
    if (one.project_id === asked.project_id) throw wrong('project_id', 'Ya está ahí. Elige otra obra.');
    if (project && project.status !== 'active') throw new AppError('INVALID_TRANSITION', 'Esa obra está detenida. Elige otra.');
    if (asked.occurred_on > (await companyDays(tx, organizationId, null)).today) throw wrong('occurred_on', 'Asígnalo el día en que llega.');
    if (!(await addAssignment(tx, person, { id: asked.id, equipment_id: one.id, project_id: asked.project_id, day: asked.occurred_on, until: asked.until_on, meter_value: one.meter_value }))) throw taken();
    await placeAt(tx, one.id, asked.project_id);
    // Whoever is in the project that it leaves must know it too.
    const summary = project ? `Asignó ${one.name} a ${project.name}.` : `Regresó ${one.name} a la empresa.`;
    for (const projectId of new Set([one.project_id, asked.project_id])) await recordChange(tx, { organizationId, userId, ...(projectId && { projectId }), action: 'equipment.write', entityType: 'equipment', entityId: one.id, summary });
    return { record: await detailOf(tx, person, one.id), created: true };
  });
}

/** Changes its state, with a reason. A failure is reported, and it ends when it is repaired. */
export async function changeStatus(person: AuthContext, equipmentId: string, input: unknown, db: Database = database()) {
  authorize(person, 'equipment.write');
  const { version: seen, status, reason } = readFields(change, input, 'Revisa el cambio de estado.');
  const { organizationId, userId } = person;
  return withOrganization(db, organizationId, async (tx) => {
    const one = await reachEquipment(tx, person, 'equipment.write', equipmentId, true);
    await checkVersion(tx, person, one, seen);
    const from: Status = one.status;
    if (!canPass(from, status)) throw new AppError('INVALID_TRANSITION', `Un equipo ${statusNames[from]} no puede pasar a ${statusNames[status]}.`);
    if (status === 'failure') throw new AppError('INVALID_TRANSITION', 'Reporta la falla para detener el equipo.');
    if (status === 'active' && (await hasCriticalFailure(tx, one.id))) throw new AppError('INVALID_TRANSITION', 'Tiene una falla crítica abierta. Márcala como reparada.');
    await setStatus(tx, one.id, status);
    await recordChange(tx, { organizationId, userId, projectId: one.project_id ?? undefined, action: 'equipment.write', entityType: 'equipment', entityId: one.id, summary: `Puso ${one.name} ${statusNames[status]}: ${reason}`, before: { status: from }, after: { status } });
    return detailOf(tx, person, one.id);
  });
}
