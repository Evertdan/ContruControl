import { z } from 'zod';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { approverOf } from '@/core/shared/approval';
import { AppError } from '@/core/shared/errors';
import { measure } from '@/core/shared/measure';
import { dec, mul } from '@/core/shared/money';
import { authorize } from '@/core/shared/permissions';
import { recordChange } from '@/db/activity';
import { database, type Database } from '@/db/client';
import { hasValidReceptions, orderItems, type Order } from '@/db/orders';
import { findOrganization } from '@/db/organizations';
import { findPayable } from '@/db/payables';
import { findProject } from '@/db/projects';
import { accountOfReception, chargedOf, chargeExcess, findExcess, findReception, hasOtherDelivery, isExcessIdTaken, linesOfReception, lockAccounts, lockMaterials, owedOf, oweReception, receptionsOf, removeExcess, reverseReception, saveExcessDecision, saveOrderStatus, waitingExcesses, type Excess } from '@/db/receptions';
import { giveBackGone, refreshCosts } from '@/db/stock';
import { withOrganization, type Transaction } from '@/db/tenant';
import { companyDays } from '@/db/transactions';
import { readFields } from '@/lib/server/fields';
import { chargeOf, taxOf } from '../domain/charges';
import { complete, findOrder, reachesOrder } from './orders';

const uuid = z.uuid().toLowerCase();
const decision = z.strictObject({ id: uuid, reception_item_id: uuid, answer: z.enum(['duplicate', 'arrived', 'returned'], 'Elige qué pasó con el material de más.') });

/**
 * Decides once what happened with the material that went over an order. Until then it is in the stock and nobody owes it.
 * A delivery that was registered twice is voided whole, also what was inside the order.
 * It is locked in the same order as a delivery: the project, the order, the account and the material.
 */
export async function resolveExcess(person: AuthContext, id: string, input: unknown, db: Database = database()) {
  authorize(person, 'order.approve');
  const asked = readFields(decision, input, 'Revisa la respuesta.');
  const { organizationId, userId } = person;
  return withOrganization(db, organizationId, async (tx) => {
    const { project_id } = await findOrder(tx, person, id);
    if (project_id) await findProject(tx, project_id, true);
    const order: Order = await findOrder(tx, person, id, true);
    if (!reachesOrder(person, 'order.approve', order)) throw new AppError('FORBIDDEN', 'No puedes decidir sobre este pedido.');
    const answerOf = async () => ({ ...(await complete(tx, await findOrder(tx, person, id))), receptions: await receptionsOf(tx, id) });
    const excess = await findExcess(tx, id, asked.reception_item_id);
    if (!excess) throw new AppError('NOT_FOUND', 'No encontramos esta entrega.');
    if (excess.decision_id === asked.id && excess.decided_by === userId && excess.decision === asked.answer) return answerOf();
    if (await isExcessIdTaken(tx, asked.id)) throw new AppError('IDEMPOTENCY_CONFLICT', 'Esa respuesta ya se guardó con otros datos.');
    if (excess.decision) throw new AppError('INVALID_TRANSITION', 'Alguien ya decidió qué pasó con este material.', undefined, await answerOf());
    if (excess.quantity === '0') throw new AppError('INVALID_TRANSITION', 'En este renglón no llegó material de más.');
    if ((await findReception(tx, excess.reception_id))?.voided_at) throw new AppError('INVALID_TRANSITION', alreadyVoided, undefined, await answerOf());

    let what = `${measure(excess.quantity, excess.unit)} de más de ${excess.product_name}`;
    if (asked.answer === 'arrived') await owe(tx, person, order, excess, asked.id);
    else {
      const isDuplicate = asked.answer === 'duplicate';
      const lines = isDuplicate ? await giveBack(tx, person, order, excess.reception_id, 'Entrega registrada dos veces', excess) : [{ ...excess, ok_quantity: excess.quantity }];
      await takeOut(tx, person, lines, `${isDuplicate ? 'Entrega registrada dos veces' : 'Devuelto al proveedor'}: ${order.folio}`, { [excess.id]: asked.id });
      if (isDuplicate) what = `una entrega registrada dos veces: ${namesOf(lines)}`;
    }
    await saveExcessDecision(tx, excess, { id: asked.id, answer: asked.answer, userId });
    if (asked.answer === 'arrived') await giveBackGone(tx, person, [asked.id]);
    if (asked.answer === 'duplicate') what += await takeWhatFits(tx, person, order);
    // What its account owes, or whether it counts, also says what the material costs.
    if (asked.answer !== 'returned') await refreshCosts(tx, excess.reception_id);
    await settleStatus(tx, order);
    const said = { duplicate: `Anuló ${what}`, arrived: `Confirmó que llegaron ${what}`, returned: `Devolvió al proveedor ${what}` }[asked.answer];
    await recordChange(tx, { organizationId, userId, ...(project_id && { projectId: project_id }), action: 'order.approve', entityType: 'purchase_order', entityId: id, summary: `${said}. Pedido ${order.folio}.`, after: { excess: asked.answer } });
    return answerOf();
  });
}

export const alreadyVoided = 'Esta entrega ya está anulada.';
export const namesOf = (lines: Excess[]) => lines.map((line) => `${measure(line.ok_quantity, line.unit)} de ${line.product_name}`).join(', ');

/** The material leaves the place where it was received. `ids` are the movements that a person already named, by line. */
export async function takeOut(tx: Transaction, person: AuthContext, lines: Excess[], reason: string, ids: Record<string, string> = {}): Promise<void> {
  const { today } = await companyDays(tx, person.organizationId, null);
  for (const line of lines) {
    if (!(await removeExcess(tx, person, { ...line, quantity: line.ok_quantity }, { id: ids[line.id] ?? crypto.randomUUID(), day: today, reason }))) throw new AppError('IDEMPOTENCY_CONFLICT', 'Esa respuesta ya se guardó con otros datos.');
  }
}

/** An order that lacks something again waits for it, and one without any delivery that counts is as when it was authorized. A closed one stays closed. */
export async function settleStatus(tx: Transaction, { id, status, status_reason }: Order): Promise<void> {
  const isShort = (await orderItems(tx, id)).some((line) => dec(line.received_quantity) < dec(line.quantity));
  const isNew = ['partial', 'received'].includes(status) && !(await hasValidReceptions(tx, id));
  // Always, so whoever has the order open finds out.
  await saveOrderStatus(tx, id, isNew ? 'approved' : status === 'received' && isShort ? 'partial' : status, status_reason);
}

/** What a delivery owed and charged stops counting, if it can be voided whole. Answers its lines, whose material still has to leave. With `repeated`, another delivery must have the same. */
export async function giveBack(tx: Transaction, person: AuthContext, order: Order, receptionId: string, reason: string, repeated?: Excess): Promise<Excess[]> {
  const refuse = (message: string) => new AppError('INVALID_TRANSITION', message);
  await lockAccounts(tx, order.id);
  const account = await accountOfReception(tx, receptionId);
  await lockMaterials(tx, order.id);
  const lines = await linesOfReception(tx, receptionId);
  if (lines.some(({ decision, is_automatic }) => decision && !is_automatic)) throw refuse(repeated ? 'Ya se decidió sobre otro material de esta entrega. No se puede anular completa.' : 'Ya se decidió qué pasó con el material de más de esta entrega. No se puede anular.');
  if (repeated && !(await hasOtherDelivery(tx, repeated))) throw refuse('No hay otra entrega de este material que pueda estar repetida.');
  if (account && account.paid_cents > 0) throw refuse('Esta entrega ya tiene pagos. Cancélalos primero en su cuenta por pagar.');
  const owed = account && account.status !== 'cancelled' ? await findPayable(tx, account.id) : undefined;
  await reverseReception(tx, person, receptionId, owed?.id);
  if (owed) {
    // The same entry as when somebody cancels it by hand.
    await recordChange(tx, {
      organizationId: person.organizationId, userId: person.userId, projectId: owed.project_id ?? undefined, action: 'payable.cancel', entityType: 'payable', entityId: owed.id,
      summary: `Canceló la cuenta por pagar de ${owed.order_folio} de ${owed.supplier}.`, before: { status: owed.status, reason: null }, after: { status: 'cancelled', reason },
    });
  }
  return lines.filter(({ ok_quantity }) => ok_quantity !== '0');
}

/**
 * After voiding, what was over the order may fit entirely in it: it was already authorized, so nobody has to answer.
 * A delivery is taken whole or not at all: if one of its lines does not fit, or its account was cancelled by hand, all of it still waits, and can still be voided. Answers what to say of it.
 */
export async function takeWhatFits(tx: Transaction, person: AuthContext, order: Order): Promise<string> {
  const lines = await orderItems(tx, order.id);
  const taken: string[] = [];
  const waiting = await waitingExcesses(tx, order.id);
  for (const receptionId of new Set(waiting.map(({ reception_id }) => reception_id))) {
    const charged = await chargedOf(tx, order.id);
    // Each line of a delivery is another line of the order.
    const some = waiting.filter(({ reception_id }) => reception_id === receptionId).map((one) => ({ one, line: lines.find(({ id }) => id === one.order_item_id)! }));
    if (some.some(({ one, line }) => dec(charged.get(line.id)?.quantity ?? '0') + dec(one.quantity) > dec(line.quantity))) continue;
    if ((await accountOfReception(tx, receptionId))?.status === 'cancelled') continue;
    for (const { one, line } of some) {
      const id = crypto.randomUUID();
      await charge(tx, person, order, one, id, chargeOf(line, charged.get(line.id), dec(one.quantity)));
      await saveExcessDecision(tx, one, { id, answer: 'arrived', userId: person.userId });
      await giveBackGone(tx, person, [id]);
      taken.push(`${measure(one.quantity, one.unit)} de ${one.product_name}`);
    }
  }
  return taken.length > 0 ? `. Ahora cabe en el pedido y se debe: ${taken.join(', ')}` : '';
}

/** Adds it to the account of its delivery and to the cost of the project, at the price that was frozen in the order. */
async function owe(tx: Transaction, person: AuthContext, order: Order, excess: Excess, decisionId: string): Promise<void> {
  const charged = await chargedOf(tx, order.id);
  const lines = await orderItems(tx, order.id);
  const cents = chargeOf(lines.find(({ id }) => id === excess.order_item_id)!, charged.get(excess.order_item_id), dec(excess.quantity));
  // After a delivery is voided, what came over the order may be inside it again.
  const subtotal = lines.reduce((sum, { id, total_cents }) => {
    const owed = (charged.get(id)?.total ?? 0n) + (id === excess.order_item_id ? cents : 0n);
    return sum + (owed > BigInt(total_cents) ? owed : BigInt(total_cents));
  }, 0n);
  const isOwn = [order.created_by, order.submitted_by].includes(person.userId);
  const needed = approverOf(isOwn ? person.role : undefined, Number(subtotal + mul(subtotal, order.tax_rate)), 0, await findOrganization(tx, person.organizationId));
  // As with an order, a manager only approves what belongs to a project.
  if (person.role !== 'admin' && needed && (needed === 'admin' || !order.project_id)) {
    throw new AppError('FORBIDDEN', isOwn ? 'No puedes confirmar material de más en un pedido que hiciste. Lo decide un Admin.' : needed === 'admin' ? 'Con este material el pedido pasa del límite del gerente. Lo decide un Admin.' : 'Este pedido es para una bodega. Lo decide un Admin.');
  }
  if (order.status === 'cancelled') throw new AppError('INVALID_TRANSITION', 'Este pedido se canceló. No se le puede sumar material.');
  const account = await accountOfReception(tx, excess.reception_id);
  if (account?.status === 'cancelled') throw new AppError('INVALID_TRANSITION', 'La cuenta por pagar de esta entrega se canceló. No se le puede sumar material.');
  await lockMaterials(tx, order.id);
  await charge(tx, person, order, excess, decisionId, cents);
}

async function charge(tx: Transaction, person: AuthContext, order: Order, excess: Excess, decisionId: string, cents: bigint): Promise<void> {
  const money = { subtotal: cents, tax: taxOf(await owedOf(tx, order.id), cents, order.tax_rate) };
  await oweReception(tx, person, excess.reception_id, money);
  await chargeExcess(tx, person, excess.id, decisionId, money);
}
