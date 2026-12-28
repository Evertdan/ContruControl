import { requiredApprover } from './money.ts';
import type { Role } from './permissions.ts';

export type Limits = { auto_approve_limit_cents: number; manager_approve_limit_cents: number };

/**
 * Who has to approve an expense or an order, or nobody. `otherToday` is what the same person already
 * spent, or ordered, in that project on the same date. A manager cannot approve what they captured, so it goes to the Admin.
 */
export function approverOf(role: Role | undefined, total: number, otherToday: number, limits: Limits): 'manager' | 'admin' | null {
  if (role === 'admin') return null;
  const needed = requiredApprover(BigInt(total), BigInt(otherToday), BigInt(limits.auto_approve_limit_cents), BigInt(limits.manager_approve_limit_cents));
  if (needed === 'none') return null;
  return role === 'manager' ? 'admin' : needed;
}
