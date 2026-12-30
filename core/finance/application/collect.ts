import { z } from 'zod';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { AppError } from '@/core/shared/errors';
import { splitPayment } from '@/core/shared/money';
import { authorize } from '@/core/shared/permissions';
import { payments } from '@/db/advances';
import { database, type Database } from '@/db/client';
import { nextFolio } from '@/db/folios';
import { findProject } from '@/db/projects';
import { activePayments, collections, findReceivable, updateBalance, type PaymentFields, type Receivable } from '@/db/receivables';
import { createRecord, findRecords, type Saved } from '@/db/records';
import { withOrganization, type Transaction } from '@/db/tenant';
import { companyDays, incomes } from '@/db/transactions';
import { readFields } from '@/lib/server/fields';
import { paymentMethods, type IncomeCategory, type PaymentMethod } from '../domain/expense';

const invalid = 'Revisa los datos del cobro.';
const newPayment = z.strictObject({
  id: z.uuid().toLowerCase(),
  amount_cents: z.int('Escribe cuánto recibiste.').positive('Escribe un monto mayor a cero.'),
  withheld_cents: z.int('Escribe la retención en pesos.').nonnegative('Escribe la retención en pesos.').default(0),
  paid_on: z.iso.date('Elige la fecha del cobro.').refine((day) => day >= '2000-01-01', 'Revisa la fecha del cobro.'),
  payment_method: z.enum(Object.keys(paymentMethods) as [PaymentMethod, ...PaymentMethod[]], 'Elige la forma de pago.'),
});
const categories: Record<Receivable['source_type'], IncomeCategory> = { advance: 'advance', estimate: 'estimate', asset_rental: 'rental', other: 'other' };

/** The money that comes in because of a payment. Its unique source prevents counting it twice. */
const receipts = { ...payments, entityType: incomes.entityType, action: incomes.action, messages: collections.messages };

export type Collected = { payment: Omit<Saved<PaymentFields>, 'archived_at'>; receivable: Receivable };

/** An account of a project that is not of this person is the same as one that does not exist. */
export async function reachReceivable(tx: Transaction, person: AuthContext, id: string): Promise<Receivable> {
  const found = z.uuid().safeParse(id).success ? await findReceivable(tx, id) : undefined;
  const isReached = authorize(person, 'income.read') === 'organization' || (found?.project_id && person.projectIds.includes(found.project_id));
  if (!found || !isReached) throw new AppError('NOT_FOUND', 'No encontramos esta cuenta por cobrar.');
  return found;
}

/** Saves what a client paid, all or a part, and its income. The tax that they withheld settles the account too, but it is not income. Two that arrive together never go over the balance. */
export async function collect(person: AuthContext, id: string, input: unknown, db: Database = database()): Promise<{ record: Collected; created: boolean }> {
  authorize(person, 'income.create');
  const asked = readFields(newPayment, input, invalid);
  const wrong = (field: string, message: string) => new AppError('VALIDATION_FAILED', invalid, { [field]: message });
  const { organizationId, userId } = person;
  return withOrganization(db, organizationId, async (tx) => {
    const { project_id } = await reachReceivable(tx, person, id);
    // The project, the account and the folio: the same order as everything else that moves money.
    if (project_id) await findProject(tx, project_id, true);
    const account = (await findReceivable(tx, id, true))!;
    const [before] = await findRecords(tx, collections, [asked.id]);
    if (before) {
      const isSame = before.receivable_id === account.id && before.amount_cents === asked.amount_cents && before.withheld_cents === asked.withheld_cents && before.paid_on === asked.paid_on && before.payment_method === asked.payment_method;
      if (!isSame) throw new AppError('IDEMPOTENCY_CONFLICT', collections.messages.duplicate);
      return { record: { payment: before, receivable: account }, created: false };
    }
    if (account.status === 'cancelled') throw new AppError('INVALID_TRANSITION', 'Esta cuenta está cancelada.', undefined, account);
    if (account.status === 'paid') throw new AppError('INVALID_TRANSITION', 'Esta cuenta ya está pagada.', undefined, account);
    const { today } = await companyDays(tx, organizationId, null);
    if (asked.paid_on > today) throw wrong('paid_on', 'La fecha no puede ser futura.');
    if (asked.amount_cents > account.pending_cents) throw wrong('amount_cents', 'El monto es mayor a lo que falta por cobrar.');
    const settled = asked.amount_cents + asked.withheld_cents;
    if (settled > account.pending_cents) throw wrong('withheld_cents', 'Lo recibido y lo retenido suman más de lo que falta por cobrar.');
    const { subtotal, tax } = splitPayment(BigInt(settled), { subtotal: BigInt(account.subtotal_cents), total: BigInt(account.total_cents) }, await activePayments(tx, account.id));
    const author = { organizationId, userId, ...(project_id && { projectId: project_id }) };
    // It is withheld from the part without VAT, so the VAT came in whole.
    if (BigInt(asked.withheld_cents) > subtotal) throw wrong('withheld_cents', 'La retención es mayor a lo que se cobra sin IVA.');
    const money = { subtotal_cents: Number(subtotal) - asked.withheld_cents, tax_cents: Number(tax) };
    const { record: payment } = await createRecord(tx, collections, author, asked.id, { receivable_id: account.id, paid_on: asked.paid_on, amount_cents: asked.amount_cents, withheld_cents: asked.withheld_cents, payment_method: asked.payment_method, ...money }, `Registró un cobro a ${account.debtor_name}.`);
    const folio = await nextFolio(tx, organizationId, 'transaction', today);
    await createRecord(tx, receipts, author, crypto.randomUUID(), {
      type: 'income', folio, project_id, budget_category_id: null, category: categories[account.source_type], description: `Cobro: ${account.description}`, occurred_on: asked.paid_on, ...money, total_cents: asked.amount_cents,
      payment_method: asked.payment_method, has_invoice: false, status: 'approved', required_approver: null, decision_reason: null, decided_by: null, source_type: 'receivable_payment', source_id: payment.id,
    }, `Registró el ingreso ${folio}: ${account.description}.`);
    await updateBalance(tx, account.id);
    return { record: { payment, receivable: (await findReceivable(tx, account.id))! }, created: true };
  });
}
