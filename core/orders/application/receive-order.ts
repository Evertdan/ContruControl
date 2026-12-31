import { z } from 'zod';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { AppError } from '@/core/shared/errors';
import { lacking } from '@/core/shared/measure';
import { dec, decimalText, mul, partialLine } from '@/core/shared/money';
import { authorize, permissions } from '@/core/shared/permissions';
import { activeMembers } from '@/db/access';
import { recordChange } from '@/db/activity';
import { database, type Database } from '@/db/client';
import { linkPhoto } from '@/db/files';
import { notify } from '@/db/notifications';
import { orderItems, type Order } from '@/db/orders';
import { findProject } from '@/db/projects';
import { chargedOf, chargeReception, findReception, insertReception, isOfTeam, receptionsOf, owedOf, saveOrderStatus, stockReception, unstocked, type ReceivedItem, type Reception } from '@/db/receptions';
import { withOrganization, type Transaction } from '@/db/tenant';
import { decimal, optional, readFields, text } from '@/lib/server/fields';
import { changed, log } from './approve-order';
import { complete, findOrder, getOrder, reachesOrder } from './orders';

const invalid = 'Revisa lo que llegó.';
const uuid = z.uuid().toLowerCase();
const quantity = decimal(4, 'Escribe una cantidad.').default('0');
const item = z.strictObject({ order_item_id: uuid, ok_quantity: quantity, damaged_quantity: quantity, reason: optional(text(500)).default(null) });
export const newReception = z.strictObject({
  id: uuid,
  received_at: z.iso.datetime({ offset: true, error: 'Revisa cuándo llegó.' }).transform((value) => new Date(value).toISOString()),
  received_by: z.string().min(1).max(200).optional(),
  notes: optional(text(500)).default(null),
  /** The person saw that it is more than what was missing, or the phone had no signal to know it. */
  accepts_excess: z.boolean().default(false),
  items: z.array(item).min(1, 'Agrega al menos un material.').max(200, 'Máximo 200 materiales.')
    .refine((items) => new Set(items.map((one) => one.order_item_id)).size === items.length, 'Un material está repetido.')
    .refine((items) => items.some((one) => one.ok_quantity !== '0' || one.damaged_quantity !== '0'), 'Escribe cuánto llegó.'),
});
const closing = z.strictObject({ version: z.int().positive(), reason: optional(text(500)).default(null) });
const minutesAhead = 5;

const isSame = (before: Reception, orderId: string, person: AuthContext, asked: z.infer<typeof newReception>) =>
  before.order_id === orderId && before.created_by === person.userId && before.received_at === asked.received_at && before.received_by === (asked.received_by ?? person.userId) && before.notes === asked.notes && before.items.length === asked.items.length
  && asked.items.every((one) => before.items.some((saved) => (['order_item_id', 'ok_quantity', 'damaged_quantity', 'reason'] as const).every((name) => saved[name] === one[name])));

const answerOf = async (tx: Transaction, person: AuthContext, orderId: string, reception: Reception) => ({ reception, unstocked: await unstocked(tx, reception.id), order: await complete(tx, await findOrder(tx, person, orderId)) });

/**
 * Saves what arrived. Two people may receive the same order at once: each one waits for the other, and what goes
 * over the order is only saved when the person accepts it, and somebody has to review it.
 */
export async function receiveOrder(person: AuthContext, id: string, input: unknown, db: Database = database()) {
  authorize(person, 'order.receive');
  const asked = readFields(newReception, input, invalid);
  const wrong = (field: string, message: string) => new AppError('VALIDATION_FAILED', invalid, { [field]: message });
  const { organizationId, userId } = person;
  return withOrganization(db, organizationId, async (tx) => {
    const { project_id } = await findOrder(tx, person, id);
    if (project_id) await findProject(tx, project_id, true);
    const order: Order = await findOrder(tx, person, id, true);
    if (!reachesOrder(person, 'order.receive', order)) throw new AppError('FORBIDDEN', 'No puedes recibir este pedido.');
    const before = await findReception(tx, asked.id);
    if (before) {
      if (!isSame(before, id, person, asked)) throw new AppError('IDEMPOTENCY_CONFLICT', 'Esa entrega ya se guardó con otros datos.');
      return { record: await answerOf(tx, person, id, before), created: false };
    }
    if (order.status === 'cancelled') throw new AppError('INVALID_TRANSITION', 'Este pedido se canceló. No se puede recibir.', undefined, await complete(tx, order));
    if (!['approved', 'partial', 'received', 'closed'].includes(order.status)) throw new AppError('INVALID_TRANSITION', 'Este pedido no está autorizado. No se puede recibir.', undefined, await complete(tx, order));
    if (Date.parse(asked.received_at) > Date.now() + minutesAhead * 60_000) throw wrong('received_at', 'La fecha no puede ser futura.');
    const received_by = asked.received_by ?? userId;
    if (!(await isOfTeam(tx, received_by))) throw wrong('received_by', 'Elige a alguien del equipo.');

    const lines = new Map((await orderItems(tx, id)).map((line) => [line.id, line]));
    const charged = await chargedOf(tx, id);
    const over: Record<string, string> = {};
    const items = asked.items.map((one, index): ReceivedItem & { total_cents: number } => {
      const line = lines.get(one.order_item_id);
      if (!line) throw wrong(`items.${index}.order_item_id`, 'Este material no es del pedido.');
      const left = dec(line.quantity) - dec(line.received_quantity);
      const pending = left > 0n ? left : 0n;
      // What came damaged came too: somebody has to know that there was more than what was missing.
      const missing = pending - dec(one.ok_quantity) - dec(one.damaged_quantity);
      if (missing < 0n) over[`items.${index}.ok_quantity`] = pending > 0n ? `Solo ${lacking(decimalText(pending), line.unit)}.` : 'Este material ya se recibió completo.';
      // Nobody asked for the excess: it is not owed until somebody reviews it.
      const due = partialLine(dec(one.ok_quantity) > pending ? decimalText(pending) : one.ok_quantity, BigInt(line.unit_price_cents), { quantity: line.quantity, total: BigInt(line.total_cents) }, [{ quantity: decimalText(dec(line.quantity) - pending), total: charged.get(line.id) ?? 0n }]);
      return { ...one, id: crypto.randomUUID(), missing_quantity: decimalText(missing > 0n ? missing : 0n), excess_quantity: decimalText(dec(one.ok_quantity) > pending ? dec(one.ok_quantity) - pending : 0n), total_cents: Number(due) };
    });
    const isOver = Object.keys(over).length > 0;
    if (!asked.accepts_excess) {
      if (order.status === 'closed') throw new AppError('INVALID_TRANSITION', 'Este pedido ya se cerró con faltantes.', undefined, await complete(tx, order));
      if (isOver) throw new AppError('VALIDATION_FAILED', 'Es más de lo que falta. Revisa si alguien ya lo recibió.', over);
    }
    const needs_review = isOver || order.status === 'closed';
    const { received_at, notes } = asked;
    if (!(await insertReception(tx, person, { id: asked.id, order_id: id, received_at, received_by, notes, needs_review, items }))) throw new AppError('IDEMPOTENCY_CONFLICT', 'Esa entrega ya se guardó con otros datos.');
    await stockReception(tx, person, asked.id);
    const subtotal = items.reduce((sum, one) => sum + BigInt(one.total_cents), 0n);
    const owed = await owedOf(tx, id);
    await chargeReception(tx, person, asked.id, { subtotal, tax: mul(owed.subtotal + subtotal, order.tax_rate) - owed.tax });
    const isComplete = (await orderItems(tx, id)).every((line) => dec(line.received_quantity) >= dec(line.quantity));
    const status = order.status === 'closed' ? 'closed' : isComplete ? 'received' : 'partial';
    const status_reason = status === order.status ? order.status_reason : null;
    // Always, so whoever closes the order without having seen this delivery finds out.
    await saveOrderStatus(tx, id, status, status_reason);
    await log(tx, person, order, 'order.receive', `${isComplete ? 'Recibió completo el' : 'Recibió parte del'} pedido ${order.folio}${needs_review ? ', con material por revisar' : ''}.`, { status, status_reason });
    if (needs_review) await askForReview(tx, person, order, asked.id);
    return { record: await answerOf(tx, person, id, (await findReception(tx, asked.id))!), created: true };
  });
}

/** Tells who captured it, whose phone could not know, and whoever approves the orders of that place. */
async function askForReview(tx: Transaction, { organizationId, userId }: AuthContext, { id, folio, status, project_id }: Order, receptionId: string): Promise<void> {
  const approves = ({ role, projectIds }: Awaited<ReturnType<typeof activeMembers>>[number]) => {
    const scope = permissions['order.approve'][role];
    return scope === 'organization' || (Boolean(scope) && (!project_id || projectIds.includes(project_id)));
  };
  const body = `${folio}: ${status === 'closed' ? 'llegó material después de cerrar el pedido' : 'llegó más de lo que faltaba'}.`;
  for (const one of await activeMembers(tx)) {
    if (one.userId === userId || approves(one)) await notify(tx, { organizationId, userId: one.userId, type: 'approvals', severity: 'warning', title: 'Entrega por revisar', body, entityType: 'purchase_order', entityId: id, period: receptionId });
  }
}

/** What is still missing will not come. It is no longer committed in the budget. */
export async function closeOrder(person: AuthContext, id: string, input: unknown, db: Database = database()) {
  authorize(person, 'order.receive');
  const { version, reason } = readFields(closing, input, 'Vuelve a abrir el pedido.');
  return withOrganization(db, person.organizationId, async (tx) => {
    const order = await findOrder(tx, person, id, true);
    if (!reachesOrder(person, 'order.receive', order)) throw new AppError('FORBIDDEN', 'No puedes cerrar este pedido.');
    if (order.status === 'closed' && order.version === version + 1 && order.status_reason === reason) return complete(tx, order);
    if (order.version !== version) throw await changed(tx, order);
    if (order.status !== 'partial') throw new AppError('INVALID_TRANSITION', 'Solo se cierra un pedido que llegó incompleto.', undefined, await complete(tx, order));
    await saveOrderStatus(tx, id, 'closed', reason);
    await log(tx, person, order, 'order.receive', `Cerró con faltantes el pedido ${order.folio}.`, { status: 'closed', status_reason: reason });
    return complete(tx, await findOrder(tx, person, id));
  });
}

/** The order with everything that arrived of it. */
export async function getOrderWithReceptions(person: AuthContext, id: string, db: Database = database()) {
  const order = await getOrder(person, id, db);
  return { ...order, receptions: await withOrganization(db, person.organizationId, (tx) => receptionsOf(tx, order.id)) };
}

/** A photo or the delivery note, from anybody who can receive the order. */
export async function addReceptionFile(tx: Transaction, person: AuthContext, fileId: string, receptionId: string): Promise<void> {
  authorize(person, 'order.receive');
  const { organizationId, userId } = person;
  const reception = await findReception(tx, receptionId);
  if (!reception) throw new AppError('NOT_FOUND', 'No encontramos esta entrega.');
  const order = await findOrder(tx, person, reception.order_id);
  if (await linkPhoto(tx, { id: fileId, organizationId, createdBy: userId }, { type: 'reception', id: receptionId }, {})) {
    await recordChange(tx, { organizationId, userId, ...(order.project_id && { projectId: order.project_id }), action: 'order.receive', entityType: 'purchase_order', entityId: order.id, summary: `Agregó una foto o remisión a una entrega del pedido ${order.folio}.` });
  }
}

/** The phone could not know what others had received: it is saved even if it is too much, and somebody reviews it. */
export async function receiveCaptured(person: AuthContext, { order_id, ...delivery }: Record<string, unknown>, db: Database) {
  const { reception } = (await receiveOrder(person, String(order_id), { ...delivery, accepts_excess: true }, db)).record;
  return { id: reception.id };
}
