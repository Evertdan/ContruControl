import { z } from 'zod';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { AppError } from '@/core/shared/errors';
import { authorize } from '@/core/shared/permissions';
import { recordChange } from '@/db/activity';
import { database, type Database } from '@/db/client';
import { findFile, isUsedElsewhere } from '@/db/files';
import { findReceipt, receiptDays, signReceipt, type SavedReceipt } from '@/db/payroll';
import { lockOperation } from '@/db/sync';
import { withOrganization, type Transaction } from '@/db/tenant';
import { readFields } from '@/lib/server/fields';
import { receiptLines, type ReceiptDay, type ReceiptLine } from '../domain/receipt';
import { findVisiblePeriod } from './payroll';

const signature = z.strictObject({ signature_file_id: z.uuid('Falta la firma.').toLowerCase() });

/** An internal receipt: it is no CFDI, and the screens and the paper say so. */
export type Receipt = SavedReceipt & { starts_on: string; ends_on: string; project_name: string | null; period_status: string; days: ReceiptDay[]; lines: ReceiptLine[] };

/** With `lock`, nobody signs, pays or cancels meanwhile: all of them take the period first. */
export async function readReceipt(tx: Transaction, person: AuthContext, id: string, lock = false): Promise<Receipt> {
  const missing = () => new AppError('NOT_FOUND', 'No encontramos este recibo.');
  const found = z.uuid().safeParse(id).success ? await findReceipt(tx, id.toLowerCase()) : undefined;
  if (!found) throw missing();
  const period = await findVisiblePeriod(tx, person, found.period_id, lock).catch((error) => { throw error instanceof AppError && error.code === 'NOT_FOUND' ? missing() : error; });
  const { starts_on, ends_on, project_name, status } = period;
  const days = await receiptDays(tx, found.id);
  return { ...(lock ? (await findReceipt(tx, found.id))! : found), starts_on, ends_on, project_name, period_status: status, days, lines: receiptLines(days) };
}

export async function getReceipt(person: AuthContext, id: string, db: Database = database()): Promise<Receipt> {
  authorize(person, 'payroll.read');
  return withOrganization(db, person.organizationId, (tx) => readReceipt(tx, person, id));
}

/** The worker signs on the phone of who pays, with an image that this person just uploaded. It is signed once. */
export async function signPayrollItem(person: AuthContext, id: string, input: unknown, db: Database = database()): Promise<Receipt> {
  authorize(person, 'payroll.write');
  const { signature_file_id: fileId } = readFields(signature, input, 'Revisa la firma.');
  const { organizationId, userId } = person;
  return withOrganization(db, organizationId, async (tx) => {
    const receipt = await readReceipt(tx, person, id, true);
    if (receipt.signature_file_id === fileId) return receipt;
    if (receipt.signed_at) throw new AppError('INVALID_TRANSITION', 'Este recibo ya está firmado y no se puede cambiar.', undefined, receipt);
    if (receipt.period_status === 'cancelled') throw new AppError('INVALID_TRANSITION', 'Este periodo está cancelado.', undefined, receipt);
    // The receipts of two periods could be signed with the same drawing at once.
    await lockOperation(tx, `file ${fileId}`);
    const file = await findFile(tx, fileId);
    const isGood = file?.status === 'ready' && file.type === 'image/png' && file.createdBy === userId && !(await isUsedElsewhere(tx, fileId, { type: 'payroll_item', id: receipt.id }));
    if (!isGood) throw new AppError('VALIDATION_FAILED', 'Revisa la firma.', { signature_file_id: 'La firma no se terminó de guardar. Firma de nuevo.' });
    await signReceipt(tx, receipt.id, fileId);
    await recordChange(tx, { organizationId, userId, action: 'payroll.write', entityType: 'payroll_item', entityId: receipt.id, summary: `Guardó la firma de ${receipt.name} en su recibo.`, after: { signature_file_id: fileId } });
    return readReceipt(tx, person, receipt.id);
  });
}
