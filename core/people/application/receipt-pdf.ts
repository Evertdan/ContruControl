import { createHash } from 'node:crypto';
import sharp from 'sharp';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { fileServices } from '@/core/files/application/files';
import { authorize } from '@/core/shared/permissions';
import { findPrintedReceipt, receiptDays } from '@/db/payroll';
import { addTaskOnce, type Tasks } from '@/db/tasks';
import { withOrganization, type Transaction } from '@/db/tenant';
import { readLogo } from '@/lib/server/pdf';
import { drawReceipt, layout, type PrintedReceipt } from './draw-receipt';
import { linesOf, readReceipt } from './receipts';

/** Only what the paper shows, so nothing else draws it again. */
async function printed(tx: Transaction, id: string): Promise<PrintedReceipt | undefined> {
  const found = await findPrintedReceipt(tx, id);
  if (!found) return undefined;
  const days = await receiptDays(tx, id);
  return { ...found, lines: await linesOf(tx, id, days, found.is_cancelled), days: days.map(({ date, project_name, day_fraction, overtime_hours, is_holiday }) => ({ date, project_name, day_fraction, overtime_hours, ...(is_holiday && { is_holiday }) })) };
}
const keyOf = (organizationId: string, id: string, receipt: PrintedReceipt) => `receipts/${organizationId}/${id}/${createHash('sha256').update(JSON.stringify([layout, receipt])).digest('hex')}`;

/** The address of the PDF, or nothing while the server draws it. */
export async function getReceiptPdf(person: AuthContext, asked: string, { db, storage } = fileServices()): Promise<string | undefined> {
  authorize(person, 'payroll.read');
  const { organizationId } = person;
  const { id, receipt } = await withOrganization(db, organizationId, async (tx) => {
    const { id } = await readReceipt(tx, person, asked);
    return { id, receipt: (await printed(tx, id))! };
  });
  const key = keyOf(organizationId, id, receipt);
  if (await storage.has(key)) return storage.downloadLink(key, 'application/pdf', `Recibo ${receipt.name} ${receipt.starts_on} al ${receipt.ends_on}.pdf`);
  await withOrganization(db, organizationId, (tx) => addTaskOnce(tx, 'receipt.pdf', { organizationId, receiptId: id }, key));
  return undefined;
}

/** Draws the receipt as it is now. Doing it again writes the same file in the same place. */
export async function makeReceiptPdf({ organizationId, receiptId }: Tasks['receipt.pdf'], { db, storage } = fileServices()): Promise<void> {
  const receipt = await withOrganization(db, organizationId, (tx) => printed(tx, receiptId));
  if (!receipt) return;
  const signature = receipt.signature_key ? await storage.read(receipt.signature_key, 10 * 1024 * 1024) : undefined;
  if (receipt.signature_key && !signature) throw new Error('The file of a signature is not there');
  const drawing = signature && (await sharp(signature).resize(960, 320, { fit: 'inside', withoutEnlargement: true }).png().toBuffer());
  await storage.write(keyOf(organizationId, receiptId, receipt), await drawReceipt(receipt, drawing, await readLogo(receipt.company, storage)), 'application/pdf');
}
