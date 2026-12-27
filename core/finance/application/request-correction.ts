import { z } from 'zod';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { AppError } from '@/core/shared/errors';
import { authorize, reaches } from '@/core/shared/permissions';
import { recordChange } from '@/db/activity';
import { database, type Database } from '@/db/client';
import { nextFolio } from '@/db/folios';
import { notify } from '@/db/notifications';
import { findOrganization } from '@/db/organizations';
import { withOrganization } from '@/db/tenant';
import { cancelExpense, companyDays, copyToCorrect, expenses, ownSources, replacementOf, type Expense } from '@/db/transactions';
import { optional, readFields, text } from '@/lib/server/fields';
import { findExpense, lockExpenses } from './expenses';

const wrongs = { amount: 'Importe', project: 'Obra', budget_category: 'Partida', receipt: 'Comprobante' } as const;
const asked = z.strictObject({
  version: z.int().positive(),
  wrong: z.enum(Object.keys(wrongs) as (keyof typeof wrongs)[], 'Elige qué está mal.'),
  note: z.preprocess((value) => value ?? null, optional(text(500))),
});

/**
 * An approved expense is never changed: it is cancelled, its cost goes back, and a rejected copy with
 * the same receipts waits for whoever captured it. Asking again answers the same copy.
 */
export async function requestCorrection(person: AuthContext, id: string, input: unknown, db: Database = database()): Promise<Expense> {
  authorize(person, 'expense.request_correction');
  const { version, wrong, note } = readFields(asked, input, 'Revisa qué hay que corregir.');
  const reason = [wrongs[wrong], note].filter(Boolean).join(': ');
  const { organizationId, userId, role } = person;
  return withOrganization(db, organizationId, async (tx) => {
    const seen = await findExpense(tx, person, id);
    await lockExpenses(tx, organizationId, seen.created_by, seen.project_id);
    const expense = await findExpense(tx, person, id, true);
    if (!reaches(person, 'expense.request_correction', { projectId: expense.project_id, createdBy: expense.created_by })) throw new AppError('FORBIDDEN', 'Lo pide un Admin.');
    const copy = await replacementOf(tx, expense.id);
    if (copy) return findExpense(tx, person, copy);
    if (expense.status !== 'approved') throw new AppError('INVALID_TRANSITION', 'Solo se pide corregir un gasto autorizado.', undefined, expense);
    if (!ownSources.includes(expense.source_type)) throw new AppError('INVALID_TRANSITION', 'Este movimiento viene de un pago. Corrígelo desde ese pago.');
    if (role !== 'admin' && expense.total_cents > (await findOrganization(tx, organizationId)).manager_approve_limit_cents) throw new AppError('FORBIDDEN', 'Este gasto pasa de tu límite. Lo pide un Admin.');
    if (expense.version !== version) throw new AppError('VERSION_CONFLICT', expenses.messages.changed, undefined, expense);

    await cancelExpense(tx, { organizationId, userId }, expense.id, reason);
    const folio = await nextFolio(tx, organizationId, 'transaction', (await companyDays(tx, organizationId, null)).today);
    const replacement = await copyToCorrect(tx, { organizationId, userId }, expense.id, folio, reason);
    const change = { organizationId, userId, projectId: expense.project_id ?? undefined, action: 'expense.request_correction' as const, entityType: 'expense' as const };
    await recordChange(tx, { ...change, entityId: expense.id, summary: `Pidió corregir el gasto ${expense.folio}: ${expense.description}.`, before: { status: 'approved', decision_reason: null }, after: { status: 'cancelled', decision_reason: reason } });
    await recordChange(tx, { ...change, entityId: replacement, summary: `Creó el gasto ${folio} para corregir el ${expense.folio}.`, after: { status: 'rejected', decision_reason: reason, replaces_id: expense.id } });
    if (expense.created_by !== userId) {
      await notify(tx, { organizationId, userId: expense.created_by, type: 'approvals', severity: 'warning', title: 'Corrige un gasto', body: `${expense.description}: ${reason}`, entityType: 'expense', entityId: replacement, period: 'requested' });
    }
    return findExpense(tx, person, replacement);
  });
}
