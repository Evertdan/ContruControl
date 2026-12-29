import { expect, test } from 'vitest';
import { withDeduction, payOf, type UnpaidDay } from './payroll';

const days = (count: number, change: Partial<UnpaidDay> = {}): UnpaidDay[] =>
  Array.from({ length: count }, (_, i) => ({ id: `${i}`, employee_id: 'jose', project_id: 'casa', budget_category_id: null, day_fraction: '1', overtime_hours: '0', daily_wage_cents: 40_000, overtime_rate_cents: 5_000, ...change }));

test('José and Miguel are paid as in guide 04', () => {
  const jose = [...days(9), ...days(3, { overtime_hours: '2' }), ...days(1, { day_fraction: '0.5' }), ...days(1, { day_fraction: '0' })];
  expect(payOf(jose, []).pay).toEqual({ full_days: 12, half_days: 1, overtime_hours: '6', gross_cents: 530_000, deductions_cents: 0, net_cents: 530_000, pending_advances_cents: 0 });
  const wage = { daily_wage_cents: 35_000 };
  const miguel = [...days(10, wage), ...days(3, { ...wage, day_fraction: '0.5' })];
  expect(payOf(miguel, [{ id: 'a', pending_cents: 500_000 }]).pay).toMatchObject({ gross_cents: 402_500, deductions_cents: 402_500, net_cents: 0, pending_advances_cents: 97_500 });
});

test('each day is charged where it was worked, with the wage that it had, and the charges add up to the gross', () => {
  const { pay, charges } = payOf([
    ...days(2), ...days(1, { budget_category_id: 'muros' }), ...days(1, { project_id: 'nave', day_fraction: '0.5', daily_wage_cents: 33_333 }), ...days(1, { project_id: 'nave', overtime_hours: '1.25', overtime_rate_cents: 3_333 }), ...days(1, { project_id: 'patio', day_fraction: '0' }),
  ], []);
  // Half of $333.33 and 1.25 h at $33.33 are rounded one by one.
  expect(charges).toEqual([{ project_id: 'casa', budget_category_id: null, amount_cents: 80_000 }, { project_id: 'casa', budget_category_id: 'muros', amount_cents: 40_000 }, { project_id: 'nave', budget_category_id: null, amount_cents: 16_667 + 40_000 + 4_166 }]);
  expect(charges.reduce((total, one) => total + one.amount_cents, 0)).toBe(pay.gross_cents);
});

test('agreeing to take less gives the same as calculating it that way', () => {
  const day: UnpaidDay = { id: 'd', employee_id: 'e', project_id: 'p', budget_category_id: null, day_fraction: '1', overtime_hours: '0', daily_wage_cents: 400_00, overtime_rate_cents: 0 };
  const advances = [{ id: 'one', pending_cents: 300_00 }, { id: 'two', pending_cents: 300_00 }];
  const all = payOf([day], advances).pay;
  for (const asked of [0, 150_00, 400_00, 900_00]) expect(withDeduction(all, asked)).toEqual(payOf([day], advances, asked).pay);
});
