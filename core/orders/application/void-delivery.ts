import { z } from 'zod';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { AppError } from '@/core/shared/errors';
import { authorize } from '@/core/shared/permissions';
import { recordChange } from '@/db/activity';
import { database, type Database } from '@/db/client';
import { findProject } from '@/db/projects';
import { findReception, receptionsOf, saveVoid } from '@/db/receptions';
import { refreshCosts } from '@/db/stock';
import { withOrganization } from '@/db/tenant';
import { readFields, text } from '@/lib/server/fields';
import { complete, findOrder, reachesOrder } from './orders';
import { alreadyVoided, giveBack, namesOf, settleStatus, takeOut, takeWhatFits } from './resolve-excess';

const voiding = z.strictObject({ reason: text(500).min(3, 'Escribe el motivo, de al menos 3 letras.') });

/**
 * Voids a delivery that was registered wrong, whatever arrived in it. It stays in the history with its reason and counts for nothing.
 * It is locked in the same order as a delivery: the project, the order, the accounts and the materials.
 */
export async function voidDelivery(person: AuthContext, id: string, receptionId: string, input: unknown, db: Database = database()) {
  authorize(person, 'order.approve');
  const { reason } = readFields(voiding, input, 'Revisa la anulación.');
  const { organizationId, userId } = person;
  return withOrganization(db, organizationId, async (tx) => {
    const { project_id } = await findOrder(tx, person, id);
    if (project_id) await findProject(tx, project_id, true);
    const order = await findOrder(tx, person, id, true);
    if (!reachesOrder(person, 'order.approve', order)) throw new AppError('FORBIDDEN', 'No puedes anular entregas de este pedido.');
    const answerOf = async () => ({ ...(await complete(tx, await findOrder(tx, person, id))), receptions: await receptionsOf(tx, order.id) });
    const reception = z.uuid().safeParse(receptionId).success ? await findReception(tx, receptionId) : undefined;
    if (reception?.order_id !== order.id) throw new AppError('NOT_FOUND', 'No encontramos esta entrega.');
    // The answer of the first time was lost.
    if (reception.voided_by === userId && reception.void_reason === reason) return answerOf();
    if (reception.voided_at || reception.items.some((one) => one.excess_decision === 'duplicate')) throw new AppError('INVALID_TRANSITION', alreadyVoided, undefined, await answerOf());

    const lines = await giveBack(tx, person, order, reception.id, `Entrega anulada: ${reason}`);
    await takeOut(tx, person, lines, `Entrega anulada: ${order.folio}`);
    await saveVoid(tx, reception.id, { reason, userId });
    const fits = await takeWhatFits(tx, person, order);
    await refreshCosts(tx, reception.id);
    await settleStatus(tx, order);
    const what = lines.length > 0 ? `: ${namesOf(lines)}` : ' que llegó dañada';
    await recordChange(tx, { organizationId, userId, ...(project_id && { projectId: project_id }), action: 'order.approve', entityType: 'purchase_order', entityId: order.id, summary: `Anuló una entrega${what}${fits}. Pedido ${order.folio}. Motivo: ${reason}`, after: { reason } });
    return answerOf();
  });
}
