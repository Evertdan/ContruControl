import { z } from 'zod';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { AppError } from '@/core/shared/errors';
import { authorize } from '@/core/shared/permissions';
import { recordChange } from '@/db/activity';
import { database, type Database } from '@/db/client';
import { withOrganization } from '@/db/tenant';
import { cancelExpense, ownSources, type Expense } from '@/db/transactions';
import { readFields, text } from '@/lib/server/fields';
import { findMovement, lockExpenses } from './expenses';

const cancellation = z.strictObject({ version: z.int().positive(), reason: text(500).min(3, 'Escribe el motivo, de al menos 3 letras.') });

/** Nothing is deleted: the movement stays with its reason, and its cost goes back to the project. Repeating it changes nothing. */
export async function cancelMovement(person: AuthContext, id: string, input: unknown, db: Database = database()): Promise<Expense> {
  authorize(person, 'expense.update');
  const { version, reason } = readFields(cancellation, input, 'Revisa la cancelación.');
  const { organizationId, userId } = person;
  return withOrganization(db, organizationId, async (tx) => {
    const seen = await findMovement(tx, person, id);
    authorize(person, `${seen.type}.update`);
    await lockExpenses(tx, organizationId, seen.created_by, seen.project_id);
    const movement = await findMovement(tx, person, id, true);
    if (movement.status === 'cancelled' && movement.decided_by === userId && movement.decision_reason === reason) return movement;
    if (!ownSources.includes(movement.source_type)) throw new AppError('INVALID_TRANSITION', 'Este movimiento viene de un cobro o un pago. Cancélalo desde ahí.');
    if (movement.status !== 'approved') throw new AppError('INVALID_TRANSITION', movement.status === 'cancelled' ? 'Este movimiento ya está cancelado.' : 'Solo se cancela un gasto autorizado.', undefined, movement);
    if (movement.version !== version) throw new AppError('VERSION_CONFLICT', 'Alguien cambió este movimiento. Revisa los datos actuales.', undefined, movement);
    await cancelExpense(tx, { organizationId, userId }, movement.id, reason);
    await recordChange(tx, {
      organizationId, userId, projectId: movement.project_id ?? undefined, action: `${movement.type}.update`, entityType: movement.type, entityId: movement.id,
      summary: `Canceló el ${movement.type === 'expense' ? 'gasto' : 'ingreso'} ${movement.folio}: ${movement.description}.`,
      before: { status: 'approved', decision_reason: movement.decision_reason }, after: { status: 'cancelled', decision_reason: reason },
    });
    return findMovement(tx, person, id);
  });
}
