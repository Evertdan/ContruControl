import { z } from 'zod';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { approverOf } from '@/core/shared/approval';
import { AppError } from '@/core/shared/errors';
import { measure } from '@/core/shared/measure';
import { mul } from '@/core/shared/money';
import { authorize } from '@/core/shared/permissions';
import { recordChange } from '@/db/activity';
import { database, type Database } from '@/db/client';
import type { Order } from '@/db/orders';
import { findOrganization } from '@/db/organizations';
import { findProject } from '@/db/projects';
import { accountOfReception, chargeExcess, findExcess, isExcessIdTaken, keptExcess, owedOf, oweReception, receptionsOf, removeExcess, saveExcessDecision, saveOrderStatus, type Excess } from '@/db/receptions';
import { withOrganization, type Transaction } from '@/db/tenant';
import { companyDays } from '@/db/transactions';
import { readFields } from '@/lib/server/fields';
import { complete, findOrder, reachesOrder } from './orders';

const uuid = z.uuid().toLowerCase();
const decision = z.strictObject({ id: uuid, reception_item_id: uuid, answer: z.enum(['duplicate', 'arrived', 'returned'], 'Elige qué pasó con el material de más.') });

/**
 * Decides once what happened with the material that went over an order. Until then it is in the stock and nobody owes it.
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

    if (asked.answer === 'arrived') await owe(tx, person, order, excess, asked.id);
    else {
      const { today } = await companyDays(tx, organizationId, null);
      const reason = `${asked.answer === 'duplicate' ? 'Entrega registrada dos veces' : 'Devuelto al proveedor'}: ${order.folio}`;
      if (!(await removeExcess(tx, person, excess, { id: asked.id, day: today, reason }))) throw new AppError('IDEMPOTENCY_CONFLICT', 'Esa respuesta ya se guardó con otros datos.');
    }
    await saveExcessDecision(tx, excess, { id: asked.id, answer: asked.answer, userId });
    // Nothing of its status changes, but whoever has the order open finds out.
    await saveOrderStatus(tx, id, order.status, order.status_reason);
    const what = `${measure(excess.quantity, excess.unit)} de más de ${excess.product_name}`;
    const said = { duplicate: `Anuló ${what}: la entrega se registró dos veces`, arrived: `Confirmó que llegaron ${what}`, returned: `Devolvió al proveedor ${what}` }[asked.answer];
    await recordChange(tx, { organizationId, userId, ...(project_id && { projectId: project_id }), action: 'order.approve', entityType: 'purchase_order', entityId: id, summary: `${said}. Pedido ${order.folio}.`, after: { excess: asked.answer } });
    return answerOf();
  });
}

/** Adds it to the account of its delivery and to the cost of the project, at the price that was frozen in the order. */
async function owe(tx: Transaction, person: AuthContext, order: Order, excess: Excess, decisionId: string): Promise<void> {
  const cents = mul(BigInt(excess.unit_price_cents), excess.quantity);
  const subtotal = BigInt(order.subtotal_cents) + (await keptExcess(tx, order.id)) + cents;
  const isOwn = [order.created_by, order.submitted_by].includes(person.userId);
  const needed = approverOf(isOwn ? person.role : undefined, Number(subtotal + mul(subtotal, order.tax_rate)), 0, await findOrganization(tx, person.organizationId));
  // As with an order, a manager only approves what belongs to a project.
  if (person.role !== 'admin' && needed && (needed === 'admin' || !order.project_id)) {
    throw new AppError('FORBIDDEN', isOwn ? 'No puedes confirmar material de más en un pedido que hiciste. Lo decide un Admin.' : needed === 'admin' ? 'Con este material el pedido pasa del límite del gerente. Lo decide un Admin.' : 'Este pedido es para una bodega. Lo decide un Admin.');
  }
  if (order.status === 'cancelled') throw new AppError('INVALID_TRANSITION', 'Este pedido se canceló. No se le puede sumar material.');
  const account = await accountOfReception(tx, excess.reception_id);
  if (account?.status === 'cancelled') throw new AppError('INVALID_TRANSITION', 'La cuenta por pagar de esta entrega se canceló. No se le puede sumar material.');
  const owed = await owedOf(tx, order.id);
  await oweReception(tx, person, excess.reception_id, { subtotal: cents, tax: mul(owed.subtotal + cents, order.tax_rate) - owed.tax });
  await chargeExcess(tx, person, excess.id, decisionId, cents);
}
