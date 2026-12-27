import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { fileServices } from '@/core/files/application/files';
import { AppError } from '@/core/shared/errors';
import { authorize } from '@/core/shared/permissions';
import { recordChange } from '@/db/activity';
import { database, type Database } from '@/db/client';
import { findPrintedOrder, type PrintedOrder } from '@/db/orders';
import { addTaskOnce, type Tasks } from '@/db/tasks';
import { withOrganization, type Transaction } from '@/db/tenant';
import { readFields } from '@/lib/server/fields';
import { readLogo } from '@/lib/server/pdf';
import { orderMessage } from '../domain/order-message';
import { drawOrder, layout } from './draw-order';
import { complete, findOrder, reachesOrder } from './orders';

/** The name says what is inside, so an order that changed never opens an old PDF. */
const keyOf = (organizationId: string, id: string, order: PrintedOrder) => `orders/${organizationId}/${id}/${createHash('sha256').update(JSON.stringify([layout, order])).digest('hex')}`;

async function printed(tx: Transaction, person: AuthContext, asked: string) {
  const order = await findOrder(tx, person, asked);
  const paper = await findPrintedOrder(tx, order.id);
  if (!paper) throw new AppError('INVALID_TRANSITION', 'Este pedido no está autorizado. Todavía no se puede compartir.');
  return { order, paper };
}

/** The address of the PDF, or nothing while the server draws it. */
export async function getOrderPdf(person: AuthContext, asked: string, { db, storage } = fileServices()): Promise<string | undefined> {
  authorize(person, 'order.read');
  const { organizationId } = person;
  const { order: { id }, paper } = await withOrganization(db, organizationId, (tx) => printed(tx, person, asked));
  const key = keyOf(organizationId, id, paper);
  if (await storage.has(key)) return storage.downloadLink(key, 'application/pdf', `${paper.folio} ${paper.supplier}.pdf`);
  await withOrganization(db, organizationId, (tx) => addTaskOnce(tx, 'order.pdf', { organizationId, orderId: id }, key));
  return undefined;
}

/** Doing it again writes the same file in the same place. */
export async function makeOrderPdf({ organizationId, orderId }: Tasks['order.pdf'], { db, storage } = fileServices()): Promise<void> {
  const paper = await withOrganization(db, organizationId, (tx) => findPrintedOrder(tx, orderId));
  if (paper) await storage.write(keyOf(organizationId, orderId, paper), await drawOrder(paper, await readLogo(paper.company, storage)), 'application/pdf');
}

const channels = { whatsapp: 'WhatsApp', email: 'correo', other: 'otro medio' };
const share = z.strictObject({ channel: z.enum(Object.keys(channels) as [keyof typeof channels]) });
/** Notes who sent it and how, and gives the message ready to send. The person sends it from their phone. */
export async function shareOrder(person: AuthContext, asked: string, input: unknown, db: Database = database()) {
  authorize(person, 'order.share');
  const { channel } = readFields(share, input, 'Elige cómo compartir el pedido.');
  return withOrganization(db, person.organizationId, async (tx) => {
    const { order, paper } = await printed(tx, person, asked);
    if (!reachesOrder(person, 'order.share', order)) throw new AppError('FORBIDDEN', 'No tienes permiso para compartir este pedido.');
    await recordChange(tx, { organizationId: person.organizationId, userId: person.userId, ...(order.project_id && { projectId: order.project_id }), action: 'order.share', entityType: 'purchase_order', entityId: order.id, summary: `Compartió el pedido ${paper.folio} por ${channels[channel]}.`, after: { channel } });
    const { supplier } = await complete(tx, order);
    return orderMessage({ ...paper, supplier });
  });
}
