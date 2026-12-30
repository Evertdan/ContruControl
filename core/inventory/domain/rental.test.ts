import { expect, test } from 'vitest';
import { lateCharge, rentalCharge, wholePeriods, type RatePeriod } from './rental';

test.each<[RatePeriod, string, string, number]>([
  ['day', '2026-01-10', '2026-01-10', 1], ['day', '2026-01-10', '2026-01-11', 1], ['day', '2026-01-10', '2026-01-20', 10],
  ['week', '2026-01-10', '2026-01-10', 1], ['week', '2026-01-10', '2026-01-17', 1], ['week', '2026-01-10', '2026-01-18', 2], ['week', '2026-01-10', '2026-01-20', 2], ['week', '2026-01-10', '2026-01-24', 2],
  ['month', '2026-01-10', '2026-01-10', 1], ['month', '2026-01-10', '2026-02-10', 1], ['month', '2026-01-10', '2026-02-11', 2], ['month', '2025-12-15', '2026-01-10', 1],
  // A month without that day ends on its last one, and the next period keeps the first day.
  ['month', '2026-01-31', '2026-02-28', 1], ['month', '2026-01-31', '2026-03-01', 2], ['month', '2026-01-31', '2026-03-31', 2], ['month', '2028-01-31', '2028-02-29', 1], ['month', '2026-02-28', '2026-03-31', 2], ['month', '2026-11-30', '2027-02-28', 3],
])('by %s, from %s to %s, it charges %i', (period, from, to, expected) => {
  expect(wholePeriods(period, from, to)).toBe(expected);
});

test('it cannot come back before it leaves', () => {
  expect(() => wholePeriods('week', '2026-01-10', '2026-01-09')).toThrow('INVALID_RANGE');
});

test('the calculation is shown with its periods, its price and its total', () => {
  expect(rentalCharge('week', 500_00, '2026-01-10', '2026-01-20')).toEqual({ amount: '1,000', text: '2 semanas × $500 = $1,000' });
  expect(rentalCharge('day', 120_50, '2026-01-10', '2026-01-10').text).toBe('1 día × $120.50 = $120.50');
  expect(rentalCharge('month', 3_000_00, '2026-01-10', '2026-02-11').text).toBe('2 meses × $3,000 = $6,000');
});

test('a late return charges only the periods beyond the agreed ones', () => {
  const late = (returned: string, agreed = '2026-01-20') => lateCharge('week', 500_00, '2026-01-10', agreed, returned)?.text;
  // Ten days were charged as two weeks: the fourteenth one is already paid.
  expect([late('2026-01-20'), late('2026-01-23'), late('2026-01-24')]).toEqual([undefined, undefined, undefined]);
  expect([late('2026-01-25'), late('2026-02-01')]).toEqual(['1 semana × $500 = $500', '2 semanas × $500 = $1,000']);
  expect(lateCharge('day', 100_00, '2026-01-10', '2026-01-12', '2026-01-15')?.amount).toBe('300');
  expect(lateCharge('month', 3_000_00, '2026-01-31', '2026-02-28', '2026-03-01')?.text).toBe('1 mes × $3,000 = $3,000');
});
