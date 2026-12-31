import { listQueue } from './queue.ts';
import { listRecords } from './records.ts';
import type { LocalStore } from './store.ts';

export const type = 'transaction.create';
type Fields = { id: string; description: string; category: string; occurred_on: string; total_cents: number; project_id: string | null; /** Absent until the server saves it. */ source_type?: string };
type Saved = Fields & { status: 'pending' | 'approved' | 'rejected' | 'cancelled'; created_by: string; required_approver: 'manager' | 'admin' | null; decision_reason: string | null };
/** `waiting` has not been sent, and `refused` was not accepted by the server: `problem` says why. */
export type OwnExpense = Fields & { status: Saved['status'] | 'waiting' | 'refused'; required_approver: Saved['required_approver']; problem: string | null };

/** What this person captured, as far as this phone knows: first what has not reached the server. */
export async function listOwnExpenses(store: LocalStore): Promise<OwnExpense[]> {
  const queued = (await listQueue(store)).filter((one) => one.type === type).reverse().map(({ payload, state, error }): OwnExpense => ({ ...(payload as Fields), status: state === 'pending' ? 'waiting' : 'refused', required_approver: null, problem: error?.message ?? null }));
  const waiting = new Set(queued.map(({ id }) => id));
  const saved = (await listRecords<Saved>(store, 'expense')).filter((one) => one.created_by === store.account.userId && !waiting.has(one.id)).sort((a, b) => b.occurred_on.localeCompare(a.occurred_on));
  return [...queued, ...saved.map(({ decision_reason, ...one }) => ({ ...one, problem: decision_reason }))];
}

/** What counts for the limit of a day in a project, as the server adds it up: paying an account or the payroll is not a purchase. */
export const spentThatDay = (own: OwnExpense[], projectId: string | null, day: string): number =>
  own.filter((one) => ['direct', 'equipment_event'].includes(one.source_type ?? 'direct') && one.project_id === projectId && one.occurred_on === day && !['rejected', 'cancelled', 'refused'].includes(one.status)).reduce((sum, one) => sum + one.total_cents, 0);
