import { z } from 'zod';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { recoversVat } from '@/core/shared/cost-vat';
import { AppError } from '@/core/shared/errors';
import { splitPayment } from '@/core/shared/money';
import { authorize } from '@/core/shared/permissions';
import { recordChange } from '@/db/activity';
import { payments } from '@/db/advances';
import { database, type Database } from '@/db/client';
import { nextFolio } from '@/db/folios';
import { cancelOutgoing, cancelPayableAccount, chargePaidVat, fuelOf, hadInvoice, outgoing, updateOwed, validPayments, type Payable } from '@/db/payables';
import { findProject } from '@/db/projects';
import { wasCancelledBy } from '@/db/receivables';
import { createRecord, findRecords } from '@/db/records';
import { refreshPaidCosts } from '@/db/stock';
import { withOrganization, type Transaction } from '@/db/tenant';
import { companyDays } from '@/db/transactions';
import { readFields, text } from '@/lib/server/fields';
import { paymentMethods, type PaymentMethod } from '../domain/expense';
import { reachPayable, withPayments } from './payables';

const invalid = 'Revisa los datos del pago.';
const newPayment = z.strictObject({
  id: z.uuid().toLowerCase(),
  amount_cents: z.int('Escribe cuánto pagaste.').positive('Escribe un monto mayor a cero.'),
  paid_on: z.iso.date('Elige la fecha del pago.').refine((day) => day >= '2000-01-01', 'Revisa la fecha del pago.'),
  payment_method: z.enum(Object.keys(paymentMethods) as [PaymentMethod, ...PaymentMethod[]], 'Elige la forma de pago.'),
  /** A screen that was open before this question does not send it: then the VAT counts as recovered, as it always did. */
  has_invoice: z.boolean('Indica si tienes la factura.').optional(),
});
const cancellation = z.strictObject({ version: z.int().positive(), reason: text(500).min(3, 'Escribe el motivo, de al menos 3 letras.') });

/** The project, the account and the folio: the same order as everything else that moves money. */
async function lockPayable(tx: Transaction, id: string): Promise<Payable> {
  const { project_id } = await reachPayable(tx, id);
  if (project_id) await findProject(tx, project_id, true);
  return reachPayable(tx, id, true);
}
const nameOf = ({ order_folio, supplier }: Payable) => (order_folio ? `${order_folio} de ${supplier}` : supplier);

/** Saves what was paid to a supplier, all or a part. It is money that goes out: the project was charged when the material arrived, and now only for the VAT that is not recovered. In a warehouse, that VAT is a cost of the material. */
export async function payPayable(person: AuthContext, id: string, input: unknown, db: Database = database()) {
  authorize(person, 'order.pay');
  const asked = readFields(newPayment, input, invalid);
  const wrong = (field: string, message: string) => new AppError('VALIDATION_FAILED', invalid, { [field]: message });
  const { organizationId, userId } = person;
  return withOrganization(db, organizationId, async (tx) => {
    const account = await lockPayable(tx, id);
    const [before] = await findRecords(tx, outgoing, [asked.id]);
    if (before) {
      const isSame = before.payable_id === account.id && before.amount_cents === asked.amount_cents && before.paid_on === asked.paid_on && before.payment_method === asked.payment_method
        && (asked.has_invoice === undefined || asked.has_invoice === (await hadInvoice(tx, before.id)));
      if (!isSame) throw new AppError('IDEMPOTENCY_CONFLICT', outgoing.messages.duplicate);
      return { record: await withPayments(tx, account.id), created: false };
    }
    if (account.status === 'cancelled') throw new AppError('INVALID_TRANSITION', 'Esta cuenta está cancelada.', undefined, account);
    if (account.status === 'paid') throw new AppError('INVALID_TRANSITION', 'Esta cuenta ya está pagada.', undefined, account);
    const { today } = await companyDays(tx, organizationId, null);
    if (asked.paid_on > today) throw wrong('paid_on', 'La fecha no puede ser futura.');
    if (asked.amount_cents > account.pending_cents) throw wrong('amount_cents', 'El monto es mayor a lo que falta por pagar.');
    const { project_id } = account;
    const { subtotal, tax } = splitPayment(BigInt(asked.amount_cents), { subtotal: BigInt(account.subtotal_cents), total: BigInt(account.total_cents) }, await validPayments(tx, account.id));
    const money = { subtotal_cents: Number(subtotal), tax_cents: Number(tax) };
    const author = { organizationId, userId, ...(project_id && { projectId: project_id }) };
    const has_invoice = asked.has_invoice ?? true;
    // The limit of cash is measured with the whole account. A warehouse is of no project: what it stores recovers its VAT unless it is lost here.
    const bought = { tax_kind: account.tax_kind ?? 'general', has_invoice, payment_method: asked.payment_method, total_cents: account.total_cents };
    const isLost = !recoversVat(bought);
    // Under that limit, cash only loses the VAT of what is fuel today. Each payment keeps its part, so all of them add up to it.
    const isFuelLost = !isLost && !recoversVat({ ...bought, is_fuel: true });
    const fuel = await fuelOf(tx, account.id);
    const fuel_tax_cents = money.tax_cents ? Number(splitPayment(tax, { subtotal: BigInt(fuel.tax_cents), total: BigInt(account.tax_cents) }, fuel.paid).subtotal) : 0;
    const lost = isLost ? money.tax_cents : isFuelLost ? fuel_tax_cents : 0;
    const lost_tax_cents = project_id ? 0 : lost;
    await createRecord(tx, outgoing, author, asked.id, { payable_id: account.id, paid_on: asked.paid_on, amount_cents: asked.amount_cents, payment_method: asked.payment_method, ...money, lost_tax_cents, fuel_tax_cents, fuel_lines: fuel.lines }, `Registró un pago de ${nameOf(account)}.`);
    if (lost_tax_cents) await refreshPaidCosts(tx, account.id);
    const transaction_id = crypto.randomUUID();
    const folio = await nextFolio(tx, organizationId, 'transaction', today);
    await createRecord(tx, payments, author, transaction_id, {
      type: 'expense', folio, project_id, budget_category_id: null, category: 'materials', description: `Pago de ${nameOf(account)}`, occurred_on: asked.paid_on, ...money, total_cents: asked.amount_cents,
      payment_method: asked.payment_method, has_invoice, status: 'approved', required_approver: null, decision_reason: null, decided_by: null, source_type: 'payable_payment', source_id: asked.id,
    }, `Registró la salida ${folio}: pago de ${nameOf(account)}.`);
    // An exempt project was already charged the VAT with the delivery.
    if (account.tax_kind === 'general' && lost) {
      await chargePaidVat(tx, author, account, { transaction_id, paid_on: asked.paid_on, tax_cents: lost, only: isFuelLost ? fuel.lines : undefined });
    }
    await updateOwed(tx, account.id);
    return { record: await withPayments(tx, account.id), created: true };
  });
}

/** A debt that nobody will pay, because the supplier forgave it. The project keeps the cost of what arrived. */
export async function cancelPayable(person: AuthContext, id: string, input: unknown, db: Database = database()) {
  authorize(person, 'payable.cancel');
  const asked = readFields(cancellation, input, 'Revisa la cancelación.');
  const { organizationId, userId } = person;
  return withOrganization(db, organizationId, async (tx) => {
    const account = await lockPayable(tx, id);
    if (account.status === 'cancelled') {
      // The same request again: nothing else changed since what it saw, and its reason is the one that stayed.
      if (account.version === asked.version + 1 && (await wasCancelledBy(tx, account.id, userId, asked.reason, 'payable'))) return withPayments(tx, account.id);
      throw new AppError('INVALID_TRANSITION', 'Esta cuenta ya está cancelada.', undefined, account);
    }
    if (account.paid_cents > 0) throw new AppError('INVALID_TRANSITION', 'Esta cuenta tiene pagos. Cancélalos primero.', undefined, account);
    if (account.version !== asked.version) throw new AppError('VERSION_CONFLICT', 'Alguien cambió esta cuenta. Revisa los datos actuales.', undefined, account);
    await cancelPayableAccount(tx, account.id);
    await recordChange(tx, {
      organizationId, userId, projectId: account.project_id ?? undefined, action: 'payable.cancel', entityType: 'payable', entityId: account.id,
      summary: `Canceló la cuenta por pagar de ${nameOf(account)}.`, before: { status: account.status, reason: null }, after: { status: 'cancelled', reason: asked.reason },
    });
    return withPayments(tx, account.id);
  });
}

/** A payment that did not go through. The money comes back, and the company owes it again. */
export async function cancelPayablePayment(person: AuthContext, id: string, paymentId: string, input: unknown, db: Database = database()) {
  authorize(person, 'order.pay');
  const asked = readFields(cancellation, input, 'Revisa la cancelación.');
  const { organizationId, userId } = person;
  return withOrganization(db, organizationId, async (tx) => {
    const account = await lockPayable(tx, id);
    const seen = await withPayments(tx, account.id);
    const payment = seen.payments.find((one) => one.id === paymentId.toLowerCase());
    if (!payment) throw new AppError('NOT_FOUND', outgoing.messages.missing);
    if (payment.cancelled_at) {
      if (payment.cancel_reason === asked.reason) return seen;
      throw new AppError('INVALID_TRANSITION', 'Este pago ya está cancelado.', undefined, seen);
    }
    if (payment.version !== asked.version) throw new AppError('VERSION_CONFLICT', outgoing.messages.changed, undefined, seen);
    await cancelOutgoing(tx, { organizationId, userId }, payment.id, asked.reason);
    if (!account.project_id) await refreshPaidCosts(tx, account.id);
    await updateOwed(tx, account.id);
    await recordChange(tx, {
      organizationId, userId, projectId: account.project_id ?? undefined, action: 'order.pay', entityType: 'payable', entityId: account.id,
      summary: `Canceló un pago de ${nameOf(account)}.`, before: { paid_cents: account.paid_cents, reason: null }, after: { paid_cents: account.paid_cents - payment.amount_cents, reason: asked.reason },
    });
    return withPayments(tx, account.id);
  });
}
