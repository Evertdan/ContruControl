import { createHash } from 'node:crypto';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { fileServices } from '@/core/files/application/files';
import { AppError } from '@/core/shared/errors';
import { findPrintedPayment, type PrintedPayment } from '@/db/receivables';
import { addTaskOnce, type Tasks } from '@/db/tasks';
import { withOrganization } from '@/db/tenant';
import { readLogo } from '@/lib/server/pdf';
import { reachReceivable } from './collect';
import { drawCollection, layout } from './draw-collection';

/** The name says what is inside, so a cancelled payment never opens the receipt from before. */
const keyOf = (organizationId: string, id: string, payment: PrintedPayment) => `collections/${organizationId}/${id}/${createHash('sha256').update(JSON.stringify([layout, payment])).digest('hex')}`;

/** The address of the receipt, or nothing while the server draws it. */
export async function getCollectionPdf(person: AuthContext, receivableId: string, asked: string, { db, storage } = fileServices()): Promise<string | undefined> {
  const { organizationId } = person;
  const id = asked.toLowerCase();
  const payment = await withOrganization(db, organizationId, async (tx) => {
    const account = await reachReceivable(tx, person, receivableId);
    const found = await findPrintedPayment(tx, id);
    if (found?.receivable_id !== account.id) throw new AppError('NOT_FOUND', 'No encontramos este cobro.');
    return found;
  });
  const key = keyOf(organizationId, id, payment);
  if (await storage.has(key)) return storage.downloadLink(key, 'application/pdf', `Recibo ${payment.folio} ${payment.debtor_name}.pdf`);
  await withOrganization(db, organizationId, (tx) => addTaskOnce(tx, 'collection.pdf', { organizationId, paymentId: id }, key));
  return undefined;
}

/** Doing it again writes the same file in the same place. */
export async function makeCollectionPdf({ organizationId, paymentId }: Tasks['collection.pdf'], { db, storage } = fileServices()): Promise<void> {
  const payment = await withOrganization(db, organizationId, (tx) => findPrintedPayment(tx, paymentId));
  if (payment) await storage.write(keyOf(organizationId, paymentId, payment), await drawCollection(payment, await readLogo(payment.company, storage)), 'application/pdf');
}
