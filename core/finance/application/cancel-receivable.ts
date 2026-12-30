import { z } from 'zod';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { AppError } from '@/core/shared/errors';
import { authorize } from '@/core/shared/permissions';
import { recordChange } from '@/db/activity';
import { database, type Database } from '@/db/client';
import { findProject } from '@/db/projects';
import { cancelAccount, cancelPayment, findReceivable, isAdvanceTaken, paymentsOf, updateBalance, wasCancelledBy } from '@/db/receivables';
import { withOrganization, type Transaction } from '@/db/tenant';
import { readFields, text } from '@/lib/server/fields';
import { reachReceivable } from './collect';

const reason = text(500).min(3, 'Escribe el motivo, de al menos 3 letras.');
const cancellation = z.strictObject({ version: z.int().positive(), reason });

/** The account, locked in the same order as everything else that moves money. */
async function lockReceivable(tx: Transaction, person: AuthContext, id: string) {
  const { project_id } = await reachReceivable(tx, person, id);
  if (project_id) await findProject(tx, project_id, true);
  return (await findReceivable(tx, id, true))!;
}
const complete = async (tx: Transaction, id: string) => ({ ...(await findReceivable(tx, id))!, payments: await paymentsOf(tx, id) });

/** An account that nobody will pay. Nothing is deleted: it stays with its reason in the activity. */
export async function cancelReceivable(person: AuthContext, id: string, input: unknown, db: Database = database()) {
  authorize(person, 'income.update');
  const asked = readFields(cancellation, input, 'Revisa la cancelación.');
  const { organizationId, userId } = person;
  return withOrganization(db, organizationId, async (tx) => {
    const account = await lockReceivable(tx, person, id);
    if (account.status === 'cancelled') {
      // The same request again: nothing else changed since what it saw, and its reason is the one that stayed.
      if (account.version === asked.version + 1 && (await wasCancelledBy(tx, account.id, userId, asked.reason))) return complete(tx, account.id);
      throw new AppError('INVALID_TRANSITION', 'Esta cuenta ya está cancelada.', undefined, account);
    }
    if (!['advance', 'asset_rental', 'other'].includes(account.source_type)) throw new AppError('INVALID_TRANSITION', 'Esta cuenta viene de otro documento. Cancélala desde ahí.');
    if (account.paid_cents > 0) throw new AppError('INVALID_TRANSITION', 'Esta cuenta tiene cobros. Cancélalos primero.', undefined, account);
    if (account.version !== asked.version) throw new AppError('VERSION_CONFLICT', 'Alguien cambió esta cuenta. Revisa los datos actuales.', undefined, account);
    if (account.source_type === 'advance' && account.project_id && (await isAdvanceTaken(tx, account.project_id, account.id))) throw new AppError('INVALID_TRANSITION', 'Una estimación ya descontó este anticipo. Cancela primero la estimación.', undefined, account);
    await cancelAccount(tx, account.id);
    await recordChange(tx, {
      organizationId, userId, projectId: account.project_id ?? undefined, action: 'income.update', entityType: 'receivable', entityId: account.id,
      summary: `Canceló la cuenta por cobrar: ${account.description}.`, before: { status: account.status, reason: null }, after: { status: 'cancelled', reason: asked.reason },
    });
    return complete(tx, account.id);
  });
}

/** A payment that did not arrive. Its income and what was withheld are cancelled with it, and the client owes all of it again. */
export async function cancelCollection(person: AuthContext, id: string, paymentId: string, input: unknown, db: Database = database()) {
  authorize(person, 'income.update');
  const asked = readFields(cancellation, input, 'Revisa la cancelación.');
  const { organizationId, userId } = person;
  return withOrganization(db, organizationId, async (tx) => {
    const account = await lockReceivable(tx, person, id);
    const payment = (await paymentsOf(tx, account.id)).find((one) => one.id === paymentId.toLowerCase());
    if (!payment) throw new AppError('NOT_FOUND', 'No encontramos este cobro.');
    if (payment.cancelled_at) {
      if (payment.cancel_reason === asked.reason) return complete(tx, account.id);
      throw new AppError('INVALID_TRANSITION', 'Este cobro ya está cancelado.', undefined, await complete(tx, account.id));
    }
    if (payment.version !== asked.version) throw new AppError('VERSION_CONFLICT', 'Alguien cambió este cobro. Revisa los datos actuales.', undefined, await complete(tx, account.id));
    await cancelPayment(tx, userId, payment.id, asked.reason);
    await updateBalance(tx, account.id);
    await recordChange(tx, {
      organizationId, userId, projectId: account.project_id ?? undefined, action: 'income.update', entityType: 'receivable', entityId: account.id,
      summary: `Canceló un cobro de ${account.description}.`,
      before: { paid_cents: account.paid_cents, withheld_cents: account.withheld_cents, reason: null },
      after: { paid_cents: account.paid_cents - payment.amount_cents - payment.withheld_cents, withheld_cents: account.withheld_cents - payment.withheld_cents, reason: asked.reason },
    });
    return complete(tx, account.id);
  });
}
