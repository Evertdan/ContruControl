import { expect, test } from 'vitest';
import { scheduledHours, warningsHere, warningText, type WorkedDay } from './labor-warnings';

const limits = [{ starts_on: '2027-01-01', double_hours: 9, triple_hours: 4 }, { starts_on: '2028-01-01', double_hours: 10, triple_hours: 4 }];
const schedule = { monday_hours: '8', tuesday_hours: '8', wednesday_hours: '8', thursday_hours: '8', friday_hours: '8', saturday_hours: '6', sunday_hours: '0' };
/** Monday, January 4, 2027 is day 1. */
const on = (day: number, overtime_hours = '0', day_fraction: WorkedDay['day_fraction'] = '1'): WorkedDay => ({ date: `2027-01-${String(day + 3).padStart(2, '0')}`, day_fraction, overtime_hours });
const codes = (all: WorkedDay[], here = all) => warningsHere(all, here, schedule, limits).map(({ code }) => code);

test('a full day has the hours of the company, and 8 in a day when nobody is expected', () => {
  expect(['2027-01-04', '2027-01-09', '2027-01-10'].map((date) => scheduledHours(schedule, date))).toEqual(['8', '6', '8']);
  // On Saturday 6 hours and 6 extra are 12; on Sunday, 8 and 4.5 are more.
  expect(codes([on(6, '6')])).toEqual(['overtime_day']);
  expect(codes([on(7, '4.5')])).toEqual(['overtime_day', 'work_day']);
});

test('a holiday that nobody worked has no hours', () => {
  expect(codes([on(1, '0', '0'), on(1, '4')])).toEqual([]);
});

test('a list warns of what its own hours are part of, with those of the other projects', () => {
  const elsewhere = [on(1, '3', '0.5'), on(2, '5'), on(3, '4'), on(4, '1')];
  const mine = on(1, '2', '0.5');
  expect(codes([...elsewhere, mine], [mine])).toEqual(['overtime_day', 'work_day', 'overtime_week']);
  // What only happened in another project is said there.
  const plain = on(5);
  expect(codes([...elsewhere, on(1, '2', '0.5'), plain], [plain])).toEqual([]);
});

test('before the first day of the table there is nothing to warn about', () => {
  const old = { date: '2026-12-31', day_fraction: '1' as const, overtime_hours: '12' };
  expect(codes([old])).toEqual([]);
  expect(warningsHere([on(1, '12')], [on(1, '12')], schedule, [])).toEqual([]);
});

test('the text says each limit, and the one of the week comes from the table', () => {
  const week = [on(1, '4.5'), on(2, '4'), on(3, '4'), on(4, '1'), on(5, '1')];
  expect(warningText(warningsHere(week, [week[0]!], schedule, limits))).toBe('Pasa de 4 horas extra en el día, 12 horas de trabajo en el día, 4 días con horas extra en la semana y 13 horas extra en la semana.');
  expect(warningText([{ code: 'overtime_week', date: '2028-01-03', most: 14 }])).toBe('Pasa de 14 horas extra en la semana.');
  // Over a whole week it says which days.
  const days = warningsHere([on(1, '4.5'), on(2, '5')], [on(1, '4.5'), on(2, '5')], schedule, limits);
  expect(warningText(days, 'José', (date) => `día ${Number(date.slice(8))}`)).toBe('José pasa de 4 horas extra en un día (día 4 y día 5) y 12 horas de trabajo en un día (día 4 y día 5).');
});
