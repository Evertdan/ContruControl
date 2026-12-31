import { z } from 'zod';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { approverOf } from '@/core/shared/approval';
import { AppError } from '@/core/shared/errors';
import { authorize } from '@/core/shared/permissions';
import { recordChange } from '@/db/activity';
import { database, type Database } from '@/db/client';
import { nextFolio } from '@/db/folios';
import { notify } from '@/db/notifications';
import { hasOwnPrice, isRaisedByManager, orderedOn, orderItems, orders, saveSubmission, saveOrderDecision, worthOf, type Order } from '@/db/orders';
import { findOrganization } from '@/db/organizations';
import { findProject } from '@/db/projects';
import { todayOf } from '@/db/quotes';
import { lockOperation } from '@/db/sync';
import { withOrganization, type Transaction } from '@/db/tenant';
import { readFields, text } from '@/lib/server/fields';
import { complete, destination, findOrder, reachesOrder } from './orders';

const version = z.int().positive();
const submission = z.strictObject({ version });
const decision = z.discriminatedUnion('decision', [
  z.strictObject({ version, decision: z.literal('approved') }),
  z.strictObject({ version, decision: z.literal('rejected'), reason: text(500).min(3, 'Escribe el motivo, de al menos 3 letras.') }),
], 'Elige si lo autorizas o lo rechazas.');

export const changed = async (tx: Transaction, order: Order) => new AppError('VERSION_CONFLICT', orders.messages.changed, undefined, await complete(tx, order));
export const log = (tx: Transaction, { organizationId, userId }: AuthContext, before: Order, action: 'order.create' | 'order.approve' | 'order.receive', summary: string, after: { status: string; status_reason: string | null }) =>
  recordChange(tx, { organizationId, userId, ...(before.project_id && { projectId: before.project_id }), action, entityType: 'purchase_order', entityId: before.id, summary, before: { status: before.status, status_reason: before.status_reason }, after });

/** Sends a draft. Within the limit of the company it is approved at once; over it, it waits for someone else. */
export async function submitOrder(person: AuthContext, id: string, input: unknown, db: Database = database()) {
  authorize(person, 'order.create');
  const { version: seen } = readFields(submission, input, 'Vuelve a abrir el pedido.');
  const { organizationId, userId, role } = person;
  return withOrganization(db, organizationId, async (tx) => {
    const asked = await findOrder(tx, person, id);
    if (!reachesOrder(person, 'order.update', asked)) throw new AppError('FORBIDDEN', 'Solo puedes enviar los pedidos que creaste.');
    // The first time already arrived, or arrives while this one waits.
    const isRepeated = (one: Order) => ['pending_approval', 'approved'].includes(one.status) && one.submitted_by === userId && one.version === seen + 1;
    if (isRepeated(asked)) return complete(tx, asked);
    // One at a time: two orders that arrive together must not both be under the limit of the day. The project is already locked for its own.
    const { projectId } = await destination(tx, person, asked.location_id, asked.supplier_id);
    if (!projectId) await lockOperation(tx, `order ${organizationId} ${userId}`);
    const order = await findOrder(tx, person, id, true);
    if (isRepeated(order)) return complete(tx, order);
    if (order.version !== seen || order.location_id !== asked.location_id || order.supplier_id !== asked.supplier_id) throw await changed(tx, order);
    if (order.status !== 'draft') throw new AppError('INVALID_TRANSITION', 'Este pedido ya se envió.', undefined, await complete(tx, order));
    if ((await orderItems(tx, id)).length === 0) throw new AppError('VALIDATION_FAILED', 'Revisa los datos del pedido.', { items: 'Agrega al menos un material.' });
    const today = await todayOf(tx, organizationId);
    const needed = approverOf(role, await worthOf(tx, id, userId), await orderedOn(tx, { userId, projectId, day: today }), await findOrganization(tx, organizationId))
      ?? (role !== 'admin' && (await hasOwnPrice(tx, id, userId)) ? (role === 'manager' ? 'admin' : 'manager') : null);
    // As with an expense, a manager only approves what belongs to a project. Nor what a manager raised: nobody approves their own.
    const required_approver = needed && (!projectId || (await isRaisedByManager(tx, id, userId))) ? 'admin' : needed;
    const folio = order.folio ?? (await nextFolio(tx, organizationId, 'purchaseOrder', today));
    await saveSubmission(tx, id, { folio, required_approver, userId, today });
    await log(tx, person, order, 'order.create', required_approver ? `Envió el pedido ${folio} a autorización.` : `Creó el pedido ${folio}, dentro del límite.`, { status: required_approver ? 'pending_approval' : 'approved', status_reason: null });
    return complete(tx, await findOrder(tx, person, id));
  });
}

/** Approves or rejects an order that waits. The first answer stays: repeating it changes nothing. */
export async function decideOrder(person: AuthContext, id: string, input: unknown, db: Database = database()) {
  authorize(person, 'order.approve');
  const answer = readFields(decision, input, 'Revisa la respuesta.');
  const { organizationId, userId, role } = person;
  return withOrganization(db, organizationId, async (tx) => {
    // The project is locked first, in the same order as when an order is sent.
    const { project_id } = await findOrder(tx, person, id);
    const project = project_id ? await findProject(tx, project_id, true) : undefined;
    const order = await findOrder(tx, person, id, true);
    const reason = answer.decision === 'rejected' ? answer.reason : null;
    if (order.status === answer.decision && order.decided_by === userId && order.status_reason === reason && order.version === answer.version + 1) return complete(tx, order);
    if (order.status !== 'pending_approval') throw new AppError('INVALID_TRANSITION', 'Este pedido ya no espera autorización.', undefined, await complete(tx, order));
    if (role !== 'admin' && [order.created_by, order.submitted_by].includes(userId)) throw new AppError('FORBIDDEN', 'No puedes autorizar un pedido que hiciste. Lo autoriza un Admin.');
    if (role !== 'admin' && order.required_approver === 'admin') throw new AppError('FORBIDDEN', 'Este pedido lo autoriza un Admin.');
    if (order.version !== answer.version || order.project_id !== project_id) throw await changed(tx, order);
    if (!reason && project && project.status !== 'active') throw new AppError('INVALID_TRANSITION', 'Esta obra está detenida. No se puede pedir material.');
    await saveOrderDecision(tx, id, { status: answer.decision, reason, userId });
    await log(tx, person, order, 'order.approve', `${reason ? 'Rechazó' : 'Autorizó'} el pedido ${order.folio}.`, { status: answer.decision, status_reason: reason });
    const after = await complete(tx, await findOrder(tx, person, id));
    if (order.submitted_by && order.submitted_by !== userId) await notify(tx, {
      organizationId, userId: order.submitted_by, type: 'approvals', entityType: 'purchase_order', entityId: id, period: `${answer.decision}:${order.version}`,
      ...(reason ? { severity: 'warning', title: 'Corrige un pedido', body: `${order.folio}: ${reason}` } : { severity: 'info', title: 'Pedido autorizado', body: `${order.folio} · ${after.supplier.name}` }),
    });
    return after;
  });
}
