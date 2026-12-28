import type { ExpenseDraft } from '@/core/finance/domain/expense-draft';

type LastUsed = Pick<ExpenseDraft, 'project_id' | 'payment_method' | 'occurred_on'>;
const placeOf = (userId: string, organizationId: string) => `cc_expense:${organizationId}:${userId}`;

/** The project and the method of the last expense. Its date too, but only on the day when it was used: tomorrow it would be a mistake. */
export function lastUsed(userId: string, organizationId: string, today: string): LastUsed {
  let kept: Partial<LastUsed> & { on?: string } = {};
  try { kept = JSON.parse(localStorage.getItem(placeOf(userId, organizationId)) ?? '{}'); } catch { /* it starts empty */ }
  return { project_id: kept.project_id ?? '', payment_method: kept.payment_method ?? 'cash', occurred_on: (kept.on === today && kept.occurred_on) || today };
}

export function keepLastUsed(userId: string, organizationId: string, today: string, { project_id, payment_method, occurred_on }: LastUsed): void {
  try { localStorage.setItem(placeOf(userId, organizationId), JSON.stringify({ project_id, payment_method, occurred_on, on: today })); } catch { /* only a shortcut is lost */ }
}
