import { expect, test } from 'vitest';
import { calendarPeriod, monthPeriod, previousPeriod } from './period';

test.each([
  ['a month', '2026-03-01', '2026-03-31', '2026-02-01', '2026-02-28'],
  ['January', '2026-01-01', '2026-01-31', '2025-12-01', '2025-12-31'],
  ['a year', '2026-01-01', '2026-12-31', '2025-01-01', '2025-12-31'],
  ['two months', '2026-03-01', '2026-04-30', '2026-01-01', '2026-02-28'],
  ['some days', '2026-01-12', '2026-01-18', '2026-01-05', '2026-01-11'],
  ['one day', '2026-03-01', '2026-03-01', '2026-02-28', '2026-02-28'],
])('%s is compared with the one before', (_, from, to, previousFrom, previousTo) => {
  expect(previousPeriod({ from, to })).toEqual({ from: previousFrom, to: previousTo });
});

test('a month has all its days', () => {
  expect([monthPeriod('2028-02-10'), monthPeriod('2026-12-31')]).toEqual([{ from: '2028-02-01', to: '2028-02-29' }, { from: '2026-12-01', to: '2026-12-31' }]);
});

test('a day is in its quarter and its year', () => {
  expect([calendarPeriod('quarter', '2026-05-31'), calendarPeriod('quarter', '2026-12-01'), calendarPeriod('year', '2028-02-29')])
    .toEqual([{ from: '2026-04-01', to: '2026-06-30' }, { from: '2026-10-01', to: '2026-12-31' }, { from: '2028-01-01', to: '2028-12-31' }]);
});
