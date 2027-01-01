import { expect, test } from 'vitest';
import type { LaborRules } from './labor';
import { payOf, type WeekDay } from './payroll';
import { holidaysOf, receiptLines, receiptLinesByLaw, type ReceiptDay } from './receipt';

const day = (change: Partial<ReceiptDay> = {}): ReceiptDay => ({ date: '2026-01-13', project_name: 'Casa', day_fraction: '1', overtime_hours: '0', daily_wage_cents: 40_000, overtime_rate_cents: 5_000, ...change });

test('the receipt of José has a line for the days, the half days and the overtime', () => {
  const days = [...Array.from({ length: 9 }, () => day()), day({ overtime_hours: '2.5' }), day({ overtime_hours: '1.5' }), day({ overtime_hours: '2' }), day({ day_fraction: '0.5' }), day({ day_fraction: '0' })];
  expect(receiptLines(days)).toEqual([
    { kind: 'full', quantity: '12', rate_cents: 40_000, amount_cents: 480_000 }, { kind: 'half', quantity: '1', rate_cents: 40_000, amount_cents: 20_000 }, { kind: 'overtime', quantity: '6', rate_cents: 5_000, amount_cents: 30_000 },
  ]);
});

test('each wage has its line, and half cents are rounded by day', () => {
  expect(receiptLines([day({ day_fraction: '0.5', daily_wage_cents: 33_333 }), day({ day_fraction: '0.5', daily_wage_cents: 33_333 }), day({ daily_wage_cents: 45_000 })])).toEqual([
    { kind: 'full', quantity: '1', rate_cents: 45_000, amount_cents: 45_000 }, { kind: 'half', quantity: '2', rate_cents: 33_333, amount_cents: 33_334 },
  ]);
});

test('by law the lines have the rest, the extra hours of each kind and the difference, and they add up', () => {
  const rules: LaborRules[] = [{ starts_on: '2027-01-01', double_hours: 9, triple_hours: 4, minimum_cents: { general: 1, border: 1 }, trade_minimum_cents: {} }];
  const on = (date: string, more: Partial<WeekDay> = {}): WeekDay => ({ id: date, employee_id: 'e', project_id: 'casa', budget_category_id: null, is_paid: false, paid_overtime_cents: null, ...day({ date, daily_wage_cents: 400_10, ...more }), ...more });
  const mine = [on('2026-12-31', { overtime_hours: '2' }), on('2027-01-01', { overtime_hours: '7.5' }), on('2027-01-02', { overtime_hours: '3', day_fraction: '0.5' })];
  const paid = on('2027-01-03', { is_paid: true, overtime_hours: '1', paid_overtime_cents: 100_00 });
  const { pay, by_law } = payOf(mine, [], undefined, { rules, includes_rest: false, days: [...mine, paid], zone: 'general', trade: null });
  const lines = receiptLinesByLaw(mine.map((one) => ({ ...one, project_name: 'Casa' })), by_law, rules, null);
  expect(lines).toEqual([
    { kind: 'full', quantity: '2', rate_cents: 400_10, amount_cents: 800_20 }, { kind: 'half', quantity: '1', rate_cents: 400_10, amount_cents: 200_05 }, { kind: 'overtime', quantity: '2', rate_cents: 50_00, amount_cents: 100_00 },
    { kind: 'rest', quantity: '1', rate_cents: 100_03, amount_cents: 100_03 },
    // The hour is $100.025: its rate is rounded, and what the hours are worth is not.
    { kind: 'overtime_double', quantity: '9', rate_cents: 100_03, amount_cents: 750_19 + 150_04 }, { kind: 'overtime_triple', quantity: '1.5', rate_cents: 150_04, amount_cents: 225_06 },
    { kind: 'overtime_difference', quantity: '1', rate_cents: 50_04, amount_cents: 50_04, date: '2027-01-03' },
  ]);
  expect(lines.reduce((all, one) => all + one.amount_cents, 0)).toBe(pay.gross_cents);
  expect(receiptLinesByLaw(mine.slice(0, 1).map((one) => ({ ...one, project_name: 'Casa' })), [], rules, null)).toEqual(receiptLines(mine.slice(0, 1).map((one) => ({ ...one, project_name: 'Casa' }))));
});

test('a holiday has its own lines, also when it was worked half a day, and they add up', () => {
  const rules: LaborRules[] = [{ starts_on: '2027-01-01', double_hours: 9, triple_hours: 4, minimum_cents: { general: 1, border: 1 }, trade_minimum_cents: {} }];
  const mine = (['0', '0.5', '1'] as const).map((day_fraction, i): WeekDay => ({ id: `${i}`, employee_id: 'e', project_id: 'casa', budget_category_id: null, is_paid: false, paid_overtime_cents: null, is_holiday: true, ...day({ date: `2027-02-0${i + 1}`, day_fraction, daily_wage_cents: 480_01 }) }));
  const { pay, by_law } = payOf(mine, [], undefined, { rules, includes_rest: true, days: mine, zone: 'general', trade: null });
  const lines = receiptLinesByLaw(mine.map((one) => ({ ...one, project_name: 'Casa', is_holiday: true })), by_law, rules, null);
  expect(lines).toEqual([
    { kind: 'full', quantity: '1', rate_cents: 480_01, amount_cents: 480_01 }, { kind: 'half', quantity: '1', rate_cents: 480_01, amount_cents: 240_01 },
    // The two halves of a day are worth the day, so one of them has the cent less.
    { kind: 'holiday', quantity: '1.5', rate_cents: 480_01, amount_cents: 480_01 + 240_00 }, { kind: 'holiday_worked', quantity: '1.5', rate_cents: 960_02, amount_cents: 480_01 + 960_02 },
  ]);
  expect(lines.reduce((all, one) => all + one.amount_cents, 0)).toBe(pay.gross_cents);
  expect(holidaysOf(by_law)).toEqual({ unworked: '1.5', worked: '1.5' });
  expect(holidaysOf([])).toBeUndefined();
});
