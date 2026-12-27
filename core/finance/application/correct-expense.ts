import { z } from 'zod';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { AppError } from '@/core/shared/errors';
import { authorize, reaches } from '@/core/shared/permissions';
import { database, type Database } from '@/db/client';
import { roleOf } from '@/db/organizations';
import { editRecord } from '@/db/records';
import { withOrganization } from '@/db/tenant';
import { expenses, type Expense } from '@/db/transactions';
import { readFields } from '@/lib/server/fields';
import { authorizeExpense, expenseFields, findExpense, lockExpenses, settle } from './expenses';

const corrected = expenseFields.extend({ version: z.int().positive() });

/** Saves the whole expense again. It always waits for approval, even when it is now within the limit. */
async function correct(person: AuthContext, id: string, input: unknown, action: 'expense.update' | 'expense.resubmit', db: Database): Promise<Expense> {
  authorize(person, action);
  const { version, ...asked } = readFields(corrected, input, 'Revisa los datos del gasto.');
  const { organizationId, userId } = person;
  return withOrganization(db, organizationId, async (tx) => {
    const before = await findExpense(tx, person, id);
    if (!reaches(person, action, { projectId: before.project_id, createdBy: before.created_by })) throw new AppError('FORBIDDEN', 'Lo corrige la persona que lo registró.');
    authorizeExpense(person, action, asked.project_id);
    // Both projects, always in the same order, so two corrections never wait for each other.
    const places = [...new Set([before.project_id, asked.project_id])].sort((one, other) => (one ?? '').localeCompare(other ?? ''));
    let project;
    for (const place of places) {
      const locked = await lockExpenses(tx, organizationId, before.created_by, place);
      if (place === asked.project_id) project = locked;
    }
    const saved = await findExpense(tx, person, id, true);
    // Repeating the request that already arrived answers what it saved.
    if (saved.version === version + 1 && saved.status === 'pending' && isSame(saved, asked)) return saved;
    if (saved.version !== version) throw new AppError('VERSION_CONFLICT', expenses.messages.changed, undefined, saved);
    if (saved.status !== 'rejected' && (saved.status !== 'pending' || action === 'expense.resubmit')) {
      throw new AppError('INVALID_TRANSITION', saved.status === 'pending' ? 'Este gasto ya espera autorización.' : 'Un gasto autorizado o cancelado no se edita. Pide su corrección.', undefined, saved);
    }
    const role = await roleOf(tx, saved.created_by);
    const { fields } = await settle(tx, organizationId, { userId: saved.created_by, role }, asked, project, saved.id);
    const required_approver = fields.required_approver ?? (role === 'admin' || role === 'manager' || !asked.project_id ? 'admin' : 'manager');
    await editRecord(
      tx, { ...expenses, action }, { organizationId, userId, projectId: saved.project_id ?? undefined }, saved.id, version,
      { ...fields, required_approver, type: 'expense', folio: saved.folio, status: 'pending', decision_reason: null, decided_by: null }, `Corrigió el gasto ${saved.folio}: ${asked.description}.`,
    );
    return findExpense(tx, person, id);
  });
}

const isSame = (saved: Expense, { tax_cents, ...rest }: z.infer<typeof expenseFields>) =>
  (tax_cents === undefined || tax_cents === saved.tax_cents) && (Object.keys(rest) as (keyof typeof rest)[]).every((name) => saved[name] === rest[name]);

/** One that waits or was rejected, by whoever keeps the books. */
export const editExpense = (person: AuthContext, id: string, input: unknown, db: Database = database()) => correct(person, id, input, 'expense.update', db);
/** A rejected one, by whoever captured it. */
export const resubmitExpense = (person: AuthContext, id: string, input: unknown, db: Database = database()) => correct(person, id, input, 'expense.resubmit', db);
