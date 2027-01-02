import { expect, test } from 'vitest';
import { type OwnExpense, spentThatDay } from '@/lib/offline/expenses';

const today = '2026-01-25';
const one = (total_cents: number, changes: Partial<OwnExpense> = {}): OwnExpense => ({ id: 'e', description: 'Gasto', category: 'materials', occurred_on: '2026-01-20', total_cents, project_id: 'p1', status: 'approved', required_approver: null, problem: null, folio: 'TRX-2026-000001', ...changes });
const spent = (...own: OwnExpense[]) => spentThatDay(own, 'p1', '2026-01-20', today);

test('a phone counts for the limit of the day the same expenses as the server', () => {
  // What waits in the phone has no source yet. Paying a supplier or the payroll has its own permission.
  expect(spent(one(100), one(20, { source_type: 'direct' }), one(3, { source_type: 'equipment_event' }), one(30_000_00, { source_type: 'payable_payment' }), one(50_000_00, { source_type: 'payroll_payment' }))).toBe(123);
});

test('it also counts once what was captured today, whatever its date', () => {
  const other = { occurred_on: '2026-01-11' };
  expect(spent(one(100, { captured_on: today }), one(20, { ...other, captured_on: today }), one(3, { ...other, captured_on: '2026-01-24' }))).toBe(120);
  // What waits will be captured when it arrives, and what was just accepted has no folio until the next download.
  expect(spent(one(100, { ...other, status: 'waiting', folio: undefined }), one(20, { ...other, folio: undefined }), one(3, { ...other, status: 'refused', folio: undefined }), one(4, { ...other, status: 'rejected', captured_on: today }))).toBe(120);
  // A phone with old data does not know the day: it counts by the date, as before.
  expect(spent(one(100), one(20, other))).toBe(100);
});
