import { expect, test } from 'vitest';
import { addDays, daysBetween, formatDay, hasExpired, isWorkday, todayIn } from './dates';

const mexico = 'America/Mexico_City';

test('the day depends on the time zone of the company, not on the server', () => {
  const evening = new Date('2026-01-06T03:30:00Z'); // 9:30 p. m. on the 5th in Mexico City
  expect(todayIn(mexico, evening)).toBe('2026-01-05');
  expect(todayIn('America/Tijuana', evening)).toBe('2026-01-05');
  expect(todayIn('UTC', evening)).toBe('2026-01-06');
});
test('a day keeps its value when it is moved, compared or shown', () => {
  expect(addDays('2026-12-30', 3)).toBe('2027-01-02');
  expect(addDays('2028-03-01', -1)).toBe('2028-02-29');
  expect(daysBetween('2026-03-01', '2026-11-01')).toBe(245); // crosses daylight saving changes in Tijuana
  expect(formatDay('2026-01-05')).toBe('5 ene 2026');
});
test('Monday to Saturday are workdays', () => {
  expect(['2026-01-03', '2026-01-04', '2026-01-05'].map(isWorkday)).toEqual([true, false, true]);
});
test('something expires when its last day ends in the time zone of the company', () => {
  expect(hasExpired('2026-01-05', mexico, new Date('2026-01-06T05:59:59Z'))).toBe(false);
  expect(hasExpired('2026-01-05', mexico, new Date('2026-01-06T06:00:00Z'))).toBe(true);
});
test.each(['2026-02-30', '2026-1-5', '05/01/2026', ''])('%j is not a valid day', (day) =>
  expect(() => addDays(day, 1)).toThrow('INVALID_DATE'));
