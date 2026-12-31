import { z } from 'zod';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { AppError } from '@/core/shared/errors';
import { authorize } from '@/core/shared/permissions';
import { recordChange } from '@/db/activity';
import { payments, pendingAdvances } from '@/db/advances';
import { employees } from '@/db/employees';
import { database, type Database } from '@/db/client';
import { findFile, isUsedElsewhere } from '@/db/files';
import { nextFolio } from '@/db/folios';
import { findReceipt, listPayslips, payReceipt, receiptDays, savedLines, setPeriodStatus, signReceipt, type SavedReceipt } from '@/db/payroll';
import { findProject } from '@/db/projects';
import { createRecord, findRecord } from '@/db/records';
import { lockOperation } from '@/db/sync';
import { withOrganization, type Transaction } from '@/db/tenant';
import { companyDays } from '@/db/transactions';
import { readFields } from '@/lib/server/fields';
import { readPage, toPage } from '@/lib/server/page';
import { receiptLines, type ReceiptDay, type ReceiptLine } from '../domain/receipt';
import { findVisiblePeriod } from './payroll';

const signature = z.strictObject({ signature_file_id: z.uuid('Falta la firma.').toLowerCase() });
const paying = z.strictObject({ payment_method: z.enum(['cash', 'transfer'], 'Elige cómo le pagas.') });

/** An internal receipt: it is no CFDI, and the screens and the paper say so. */
export type Receipt = SavedReceipt & { project_id: string | null; starts_on: string; ends_on: string; project_name: string | null; period_status: string; days: ReceiptDay[]; lines: ReceiptLine[]; /** What the worker still owes today, after this and any other receipt. */ pending_advances_cents: number };

/**
 * The lines as they were when the period was closed. A receipt from before they were kept has none and is calculated from its days.
 * So is a cancelled one: its days are free, and it only shows its amounts.
 */
export async function linesOf(tx: Transaction, id: string, days: ReceiptDay[], isCancelled: boolean): Promise<ReceiptLine[]> {
  const saved = isCancelled ? [] : await savedLines(tx, id);
  return saved.length > 0 ? saved : receiptLines(days);
}

/** With `lock`, nobody signs, pays or cancels meanwhile: all of them take the period first. */
export async function readReceipt(tx: Transaction, person: AuthContext, id: string, lock = false): Promise<Receipt> {
  const missing = () => new AppError('NOT_FOUND', 'No encontramos este recibo.');
  const found = z.uuid().safeParse(id).success ? await findReceipt(tx, id.toLowerCase()) : undefined;
  if (!found) throw missing();
  const period = await findVisiblePeriod(tx, person, found.period_id, lock).catch((error) => { throw error instanceof AppError && error.code === 'NOT_FOUND' ? missing() : error; });
  const { project_id, starts_on, ends_on, project_name, status } = period;
  const days = await receiptDays(tx, found.id);
  // The whole debt of the worker, also for who only sees some projects: the draft of the payroll shows it too.
  const pending = await pendingAdvances(tx, { employee_id: found.employee_id, state: 'open' }, { assignedOnly: false });
  return { ...(lock ? (await findReceipt(tx, found.id))! : found), project_id, starts_on, ends_on, project_name, period_status: status, days, lines: await linesOf(tx, found.id, days, status === 'cancelled'), pending_advances_cents: pending };
}

export async function getReceipt(person: AuthContext, id: string, db: Database = database()): Promise<Receipt> {
  authorize(person, 'payroll.read');
  return withOrganization(db, person.organizationId, (tx) => readReceipt(tx, person, id));
}

/** The receipts of one worker, in pages. */
export async function getPayslips(person: AuthContext, employeeId: string, query: URLSearchParams, db: Database = database()) {
  const projectIds = authorize(person, 'payroll.read') === 'organization' ? undefined : person.projectIds;
  const page = readPage(query);
  return withOrganization(db, person.organizationId, async (tx) => {
    await findRecord(tx, employees, employeeId); // another company has no such worker
    return toPage(await listPayslips(tx, page, employeeId, projectIds), page, ({ ends_on }) => ends_on);
  });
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

/**
 * Pays the net of a signed receipt: the money goes out once, today. It is no other cost of the project, because closing
 * the period already charged the days. The period is paid with its last receipt; who only had absences has nothing to receive.
 */
export async function payPayrollItem(person: AuthContext, id: string, input: unknown, db: Database = database()): Promise<Receipt> {
  authorize(person, 'payroll.write');
  const { payment_method } = readFields(paying, input, 'Revisa el pago.');
  const { organizationId, userId } = person;
  return withOrganization(db, organizationId, async (tx) => {
    const receipt = await readReceipt(tx, person, id, true);
    // The answer was lost and it is asked again. One of $0 has no payment to compare.
    if (receipt.paid_at && (!receipt.payment || receipt.payment.payment_method === payment_method)) return receipt;
    if (receipt.paid_at) throw new AppError('INVALID_TRANSITION', 'Este recibo ya está pagado.', undefined, receipt);
    if (receipt.period_status === 'cancelled') throw new AppError('INVALID_TRANSITION', 'Este periodo está cancelado.', undefined, receipt);
    if (!receipt.signed_at) throw new AppError('INVALID_TRANSITION', `Falta la firma de ${receipt.name}.`, undefined, receipt);
    const { net_cents, name, project_id, period_id } = receipt;
    if (net_cents > 0) {
      // Before the folio, in the same order as when an expense is saved, or each one would wait for the other.
      if (project_id) await findProject(tx, project_id, true);
      const { today } = await companyDays(tx, organizationId, null);
      const folio = await nextFolio(tx, organizationId, 'transaction', today);
      await createRecord(tx, payments, { organizationId, userId, ...(project_id && { projectId: project_id }) }, crypto.randomUUID(), {
        type: 'expense', folio, project_id, budget_category_id: null, category: 'labor', description: `Pago a ${name}`, occurred_on: today, subtotal_cents: net_cents, tax_cents: 0, total_cents: net_cents,
        payment_method, has_invoice: false, status: 'approved', required_approver: null, decision_reason: null, decided_by: null, source_type: 'payroll', source_id: receipt.id,
      }, `Registró la salida ${folio}: pago a ${name}.`);
    }
    const isLast = await payReceipt(tx, receipt);
    const change = { organizationId, userId, action: 'payroll.write', ...(project_id && { projectId: project_id }) } as const;
    await recordChange(tx, { ...change, entityType: 'payroll_item', entityId: receipt.id, summary: `Pagó el recibo de ${name}.`, after: { paid: true, payment_method } });
    if (isLast && receipt.period_status !== 'paid') {
      await setPeriodStatus(tx, period_id, 'paid');
      await recordChange(tx, { ...change, entityType: 'payroll_period', entityId: period_id, summary: 'Terminó de pagar una prenómina.', before: { status: 'closed' }, after: { status: 'paid' } });
    }
    return readReceipt(tx, person, receipt.id);
  });
}
