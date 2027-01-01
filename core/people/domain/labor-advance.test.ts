import { expect, test } from 'vitest';
import { deductLaborAdvances, loanLimit, loanRoom, splitAdvance } from './labor-advance';

const mason = { pay_cents: 3_360_00, days: '6', minimum_cents: 401_60, rest_included: false };

test('what was already earned in the week is on account, and the rest is a loan', () => {
  expect(splitAdvance(1_000_00, 1_440_00, 0)).toEqual({ on_account_cents: 1_000_00, loan_cents: 0 });
  expect(splitAdvance(1_000_00, 1_440_00, 800_00)).toEqual({ on_account_cents: 640_00, loan_cents: 360_00 });
  expect(splitAdvance(1_000_00, 500_00, 800_00)).toEqual({ on_account_cents: 0, loan_cents: 1_000_00 });
});

test('a pay takes at most 30 % of what goes over the minimum of the same days', () => {
  expect(loanLimit(mason)).toBe(164_64);
  expect(loanLimit({ ...mason, pay_cents: 1_960_00, days: '3.5' })).toBe(96_03);
  expect(loanLimit({ ...mason, pay_cents: 2_811_29 })).toBe(2);
  expect(loanLimit({ ...mason, pay_cents: 2_000_00 })).toBe(0);
  // The minimum with the rest included is $468.54: who earns it has nothing taken, not even one cent of rounding.
  expect(loanLimit({ ...mason, pay_cents: 6 * 468_54, rest_included: true })).toBe(0);
});

test('a loan of $1,000 leaves $835.36', () => {
  expect(deductLaborAdvances([{ id: 'a', on_account_cents: 0, loan_cents: 1_000_00 }], 3_360_00, loanLimit(mason)))
    .toEqual({ deductions: [{ id: 'a', on_account_cents: 0, loan_cents: 164_64 }], deducted_cents: 164_64, net_cents: 3_195_36, pending_cents: 835_36 });
});

test('on account goes first and whole, then the loans, each from the oldest', () => {
  const advances = [{ id: 'old', on_account_cents: 0, loan_cents: 100_00 }, { id: 'new', on_account_cents: 500_00, loan_cents: 300_00 }];
  expect(deductLaborAdvances(advances, 3_360_00, 164_64)).toEqual({
    deductions: [{ id: 'old', on_account_cents: 0, loan_cents: 100_00 }, { id: 'new', on_account_cents: 500_00, loan_cents: 64_64 }], deducted_cents: 664_64, net_cents: 2_695_36, pending_cents: 235_36,
  });
  expect(deductLaborAdvances(advances, 550_00, 164_64)).toMatchObject({ deductions: [{ id: 'old', loan_cents: 50_00 }, { id: 'new', on_account_cents: 500_00, loan_cents: 0 }], net_cents: 0 });
  expect(deductLaborAdvances(advances, 400_00, 164_64)).toMatchObject({ deductions: [{ id: 'new', on_account_cents: 400_00, loan_cents: 0 }], net_cents: 0, pending_cents: 500_00 });
});

test('agreeing to take less leaves the loans for the end, and more than the limit is never taken', () => {
  const advances = [{ id: 'old', on_account_cents: 0, loan_cents: 100_00 }, { id: 'new', on_account_cents: 500_00, loan_cents: 300_00 }];
  expect(deductLaborAdvances(advances, 3_360_00, 164_64, 400_00).deductions).toEqual([{ id: 'new', on_account_cents: 400_00, loan_cents: 0 }]);
  expect(deductLaborAdvances(advances, 3_360_00, 164_64, 520_00).deductions).toEqual([{ id: 'old', on_account_cents: 0, loan_cents: 20_00 }, { id: 'new', on_account_cents: 500_00, loan_cents: 0 }]);
  expect(deductLaborAdvances(advances, 3_360_00, 164_64, 900_00)).toEqual(deductLaborAdvances(advances, 3_360_00, 164_64));
});

test('the debt reaches 30 days of wage and no more', () => {
  expect(loanRoom(480_00, 0)).toBe(14_400_00);
  expect(loanRoom(480_00, 14_000_00)).toBe(400_00);
  expect(loanRoom(480_00, 15_000_00)).toBe(0);
});
