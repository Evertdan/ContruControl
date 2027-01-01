import { z } from 'zod';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { AppError } from '@/core/shared/errors';
import { authorize } from '@/core/shared/permissions';
import { recordChange } from '@/db/activity';
import { database, type Database } from '@/db/client';
import { findEvent, laterReading, saveUseVoid } from '@/db/equipment-events';
import type { HistoryLine } from '@/db/equipment-history';
import { findProject } from '@/db/projects';
import { withOrganization } from '@/db/tenant';
import { readFields, text } from '@/lib/server/fields';
import { detailOf } from './equipment';
import { reachEquipment } from './failures';

const voiding = z.strictObject({ reason: text(500).min(3, 'Escribe el motivo, de al menos 3 letras.') });
const no = (message: string) => new AppError('INVALID_TRANSITION', message);
const after = (what: string) => `Después ${what}. Este uso ya no se puede anular.`;
const kept: Record<HistoryLine['type'], string> = {
  usage: 'Hay un uso más reciente. Anula primero ese.', fuel: after('se cargó combustible con ese contador'), failure: after('se reparó una falla con ese contador'),
  maintenance: after('se registró un servicio con ese contador'), assignment: after('el equipo cambió de lugar'),
};

/** Voids the last use of a machine, written wrong. It stays in the history and counts for nothing. The project goes before the equipment, as in everything that costs money. */
export async function voidUse(person: AuthContext, equipmentId: string, eventId: string, input: unknown, db: Database = database()) {
  authorize(person, 'equipment.void_use');
  const { reason } = readFields(voiding, input, 'Revisa la anulación.');
  const { organizationId, userId } = person;
  return withOrganization(db, organizationId, async (tx) => {
    const found = async () => {
      const event = z.uuid().safeParse(eventId).success ? await findEvent(tx, eventId) : undefined;
      if (event?.type !== 'usage' || event.equipment_id !== equipmentId.toLowerCase()) throw new AppError('NOT_FOUND', 'No encontramos este uso.');
      return event;
    };
    const { project_id } = await found();
    const project = project_id ? await findProject(tx, project_id, true) : undefined;
    const one = await reachEquipment(tx, person, 'equipment.use', equipmentId, true);
    const use = await found();
    if (use.voided_at) {
      // The answer of the first time was lost.
      if (use.voided_by === userId && use.void_reason === reason) return detailOf(tx, person, one.id);
      throw no('Este uso ya está anulado.');
    }
    if (project?.status === 'completed') throw no('Esta obra está terminada. Reábrela para anular el uso.');
    if (project?.status === 'cancelled') throw no('Esta obra está cancelada: sus usos ya no se anulan.');
    const later = await laterReading(tx, use);
    if (later) throw no(kept[later]);
    await saveUseVoid(tx, person, use, reason);
    const answer = await detailOf(tx, person, one.id);
    // Whoever has it now must know it too.
    for (const projectId of new Set([use.project_id, one.project_id])) await recordChange(tx, {
      organizationId, userId, ...(projectId && { projectId }), action: 'equipment.void_use', entityType: 'equipment', entityId: one.id,
      summary: `Anuló ${use.hours} horas de uso de ${one.name}. Motivo: ${reason}`, before: { meter_value: one.meter_value }, after: { meter_value: answer.meter_value },
    });
    return answer;
  });
}
