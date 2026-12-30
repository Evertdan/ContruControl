import { expect, test } from 'vitest';
import { spentThatDay } from '@/lib/offline/expenses';

test('a phone counts for the limit of the day the same expenses as the server', () => {
  const one = (source_type: string | undefined, total_cents: number) => ({ id: 'e', description: 'Gasto', category: 'materials', occurred_on: '2026-01-20', total_cents, project_id: 'p1', status: 'approved' as const, required_approver: null, problem: null, ...(source_type && { source_type }) });
  // What waits in the phone has no source yet. Paying a supplier or the payroll has its own permission.
  expect(spentThatDay([one(undefined, 100), one('direct', 20), one('equipment_event', 3), one('payable_payment', 30_000_00), one('payroll_payment', 50_000_00)], 'p1', '2026-01-20')).toBe(123);
});
