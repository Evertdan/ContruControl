import { z } from 'zod';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { AppError } from '@/core/shared/errors';
import { authorize, reaches } from '@/core/shared/permissions';
import { recordChange } from '@/db/activity';
import { database, type Database } from '@/db/client';
import { notify } from '@/db/notifications';
import { findProject } from '@/db/projects';
import { withOrganization } from '@/db/tenant';
import { chargeProject, isFuelExpense, saveExpenseDecision, type Expense } from '@/db/transactions';
import { readFields, text } from '@/lib/server/fields';
import { findExpense } from './expenses';

const version = z.int().positive();
const decision = z.discriminatedUnion('decision', [
  z.strictObject({ version, decision: z.literal('approved') }),
  z.strictObject({ version, decision: z.literal('rejected'), reason: text(500).min(3, 'Escribe el motivo, de al menos 3 letras.') }),
], 'Elige si lo autorizas o lo rechazas.');

/** Approves or rejects an expense that waits. The first answer stays: repeating it changes nothing. */
export async function decideExpense(person: AuthContext, id: string, input: unknown, db: Database = database()): Promise<Expense> {
  authorize(person, 'expense.approve');
  const answer = readFields(decision, input, 'Revisa la respuesta.');
  const { organizationId, userId, role } = person;
  return withOrganization(db, organizationId, async (tx) => {
    // The project is locked first, in the same order as when an expense is saved.
    const { project_id } = await findExpense(tx, person, id);
    const project = project_id ? await findProject(tx, project_id, true) : undefined;
    const expense = await findExpense(tx, person, id, true);
    if (!reaches(person, 'expense.approve', { projectId: expense.project_id, createdBy: expense.created_by })) throw new AppError('FORBIDDEN', 'Este gasto lo autoriza un Admin.');
    const reason = answer.decision === 'rejected' ? answer.reason : null;
    if (expense.status === answer.decision && expense.decided_by === userId && expense.decision_reason === reason) return expense;
    if (expense.status !== 'pending') throw new AppError('INVALID_TRANSITION', 'Este gasto ya no espera autorización.', undefined, expense);
    if (role !== 'admin' && expense.created_by === userId) throw new AppError('FORBIDDEN', 'No puedes autorizar un gasto que registraste. Lo autoriza un Admin.');
    if (role !== 'admin' && expense.required_approver === 'admin') throw new AppError('FORBIDDEN', 'Este gasto pasa de tu límite. Lo autoriza un Admin.');
    // Someone moved it to another project while this waited: that project is not locked.
    if (expense.version !== answer.version || expense.project_id !== project_id) throw new AppError('VERSION_CONFLICT', 'Alguien cambió este gasto. Revisa los datos actuales.', undefined, expense);
    await saveExpenseDecision(tx, expense.id, { status: answer.decision, reason, userId });
    if (!reason && project) await chargeProject(tx, { organizationId, userId }, expense, { tax_kind: project.tax_kind, is_fuel: await isFuelExpense(tx, expense.id) });
    await recordChange(tx, {
      organizationId, userId, projectId: project_id ?? undefined, action: 'expense.approve', entityType: 'expense', entityId: expense.id,
      summary: `${reason ? 'Rechazó' : 'Autorizó'} el gasto ${expense.folio}: ${expense.description}.`,
      before: { status: expense.status, decision_reason: expense.decision_reason }, after: { status: answer.decision, decision_reason: reason },
    });
    if (expense.created_by !== userId) {
      await notify(tx, {
        organizationId, userId: expense.created_by, type: 'approvals', entityType: 'expense', entityId: expense.id, period: `${answer.decision}:${expense.version}`,
        ...(reason ? { severity: 'warning', title: 'Corrige un gasto', body: `${expense.description}: ${reason}` } : { severity: 'info', title: 'Gasto autorizado', body: expense.description }),
      });
    }
    return findExpense(tx, person, id);
  });
}
