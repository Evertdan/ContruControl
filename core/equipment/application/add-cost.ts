import { addExpense } from '@/core/finance/application/expenses';
import { AppError } from '@/core/shared/errors';

/** The expense of a service or a repair. When its project is stopped, the refusal names the field: the screen offers another one. */
export async function addCost(...asked: Parameters<typeof addExpense>): ReturnType<typeof addExpense> {
  try {
    return await addExpense(...asked);
  } catch (error) {
    if (error instanceof AppError && error.code === 'INVALID_TRANSITION') throw new AppError(error.code, error.message, { project_id: 'Elige otra obra.' });
    throw error;
  }
}
