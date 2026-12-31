import { expect, test } from 'vitest';
import { weekLimits, weekTotal } from './work-week';

const usual = { monday_hours: '8', tuesday_hours: '8', wednesday_hours: '8', thursday_hours: '8', friday_hours: '8', saturday_hours: '6', sunday_hours: '0' };

test('the week adds its days without rounding, and has no total while a day is not a number', () => {
  expect(weekTotal(usual)).toBe(46);
  expect(weekTotal({ ...usual, monday_hours: '8.1', tuesday_hours: '8.2' })).toBe(46.3);
  for (const text of ['', 'ocho', '-1', '8.123']) expect(weekTotal({ ...usual, sunday_hours: text })).toBeUndefined();
});

test('the limit is the one of the year, and a lower one is announced only the year before', () => {
  const rules = [['2027-01-01', 46], ['2028-01-01', 44], ['2030-01-01', 44], ['2031-01-01', 40]].map(([starts_on, week_hours]) => ({ starts_on: String(starts_on), week_hours: Number(week_hours) }));
  expect(weekLimits(rules, '2026-12-31')).toEqual({ limit: { hours: 46, year: 2027 }, next_limit: null });
  expect(weekLimits(rules, '2027-01-01')).toEqual({ limit: { hours: 46, year: 2027 }, next_limit: { hours: 44, starts_on: '2028-01-01' } });
  expect(weekLimits(rules, '2028-06-01')).toEqual({ limit: { hours: 44, year: 2028 }, next_limit: null });
  expect(weekLimits(rules, '2029-12-31')).toEqual({ limit: { hours: 44, year: 2029 }, next_limit: null }); // the same is not lower
  expect(weekLimits(rules, '2033-01-01')).toEqual({ limit: { hours: 40, year: 2033 }, next_limit: null });
});
