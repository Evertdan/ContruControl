import { z } from 'zod';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { AppError } from '@/core/shared/errors';
import { authorize, permissions } from '@/core/shared/permissions';
import { database, type Database } from '@/db/client';
import { notify } from '@/db/notifications';
import { hasReceptions, hasValidReceptions, saveCancelledOrder, saveReopenedOrder, type Order } from '@/db/orders';
import { withOrganization, type Transaction } from '@/db/tenant';
import { readFields, text } from '@/lib/server/fields';
import { changed, log } from './approve-order';
import { complete, findOrder, reachesOrder } from './orders';

const version = z.int().positive();
const reopening = z.strictObject({ version });
const cancelling = z.strictObject({ version, reason: text(500).min(3, 'Escribe el motivo, de al menos 3 letras.') });

/** Who made an order takes it back until it is approved. From then on, whoever approves orders does. */
function authorizeChange(person: AuthContext, order: Order) {
  if (order.status === 'approved' && !permissions['order.approve'][person.role]) throw new AppError('FORBIDDEN', 'Este pedido ya está autorizado. Lo cambia un gerente o un Admin.');
  if (!reachesOrder(person, 'order.update', order)) throw new AppError('FORBIDDEN', 'Solo puedes cambiar los pedidos que creaste.');
}
const isUntouched = async (tx: Transaction, order: Order, has = hasReceptions) => order.status !== 'approved' || !(await has(tx, order.id));

/** A refused or approved order is a draft again, and needs its approval again. It keeps its folio. */
export async function reopenOrder(person: AuthContext, id: string, input: unknown, db: Database = database()) {
  authorize(person, 'order.update');
  const { version: seen } = readFields(reopening, input, 'Vuelve a abrir el pedido.');
  return withOrganization(db, person.organizationId, async (tx) => {
    const order = await findOrder(tx, person, id, true);
    authorizeChange(person, order);
    // The answer of the first time was lost.
    if (order.status === 'draft' && order.version === seen + 1) return complete(tx, order);
    if (order.version !== seen) throw await changed(tx, order);
    if (!['rejected', 'approved'].includes(order.status) || !(await isUntouched(tx, order))) throw new AppError('INVALID_TRANSITION', 'Este pedido ya no se puede editar.', undefined, await complete(tx, order));
    await saveReopenedOrder(tx, id);
    await log(tx, person, order, 'order.create', `Reabrió el pedido ${order.folio} para editarlo.`, { status: 'draft', status_reason: null });
    return complete(tx, await findOrder(tx, person, id));
  });
}

/** Nobody can receive it any more, and its amount is no longer committed in the budget. The supplier gets no message. */
export async function cancelOrder(person: AuthContext, id: string, input: unknown, db: Database = database()) {
  authorize(person, 'order.update');
  const { version: seen, reason } = readFields(cancelling, input, 'Revisa la cancelación.');
  const { organizationId, userId } = person;
  return withOrganization(db, organizationId, async (tx) => {
    const order = await findOrder(tx, person, id, true);
    if (order.status === 'cancelled' && order.version === seen + 1 && order.decided_by === userId && order.status_reason === reason) return complete(tx, order);
    authorizeChange(person, order);
    if (order.version !== seen) throw await changed(tx, order);
    if (!['draft', 'pending_approval', 'approved'].includes(order.status) || !(await isUntouched(tx, order, hasValidReceptions))) throw new AppError('INVALID_TRANSITION', 'Este pedido ya no se puede cancelar.', undefined, await complete(tx, order));
    await saveCancelledOrder(tx, id, { reason, userId });
    const name = order.folio ? `el pedido ${order.folio}` : 'un pedido en borrador';
    await log(tx, person, order, 'order.create', `Canceló ${name}.`, { status: 'cancelled', status_reason: reason });
    const author = order.submitted_by ?? order.created_by;
    if (author !== userId) await notify(tx, { organizationId, userId: author, type: 'approvals', entityType: 'purchase_order', entityId: id, period: 'cancelled', severity: 'warning', title: 'Pedido cancelado', body: `${order.folio ?? 'Borrador'}: ${reason}` });
    return complete(tx, await findOrder(tx, person, id));
  });
}
