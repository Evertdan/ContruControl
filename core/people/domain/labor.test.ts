import { expect, test } from 'vitest';
import { belowMinimum, dayPays, laborWarnings, minimumWage, overtimePays, restParts, rulesOn, type LaborDay, type LaborRules } from './labor';

const y2027: LaborRules = { starts_on: '2027-01-01', double_hours: 9, triple_hours: 4, minimum_cents: { general: 348_12, border: 462_91 }, trade_minimum_cents: { mason: 401_60 } };
const y2028: LaborRules = { ...y2027, starts_on: '2028-01-01', double_hours: 10 };
const rules = [y2027, y2028];

/** Monday, January 4, 2027 is day 1. */
const on = (day: number, over: Partial<LaborDay> = {}): LaborDay =>
  ({ date: `2027-01-${String(day + 3).padStart(2, '0')}`, day_fraction: '1', holiday: false, daily_wage_cents: 480_00, overtime_hours: '0', overtime_rate_cents: 0, ...over });
const week = (days: number, over: Record<number, Partial<LaborDay>> = {}) => Array.from({ length: days }, (_, i) => on(i + 1, over[i + 1]));
const extra = (hours: string, over: Partial<LaborDay> = {}) => ({ overtime_hours: hours, ...over });
const sum = (values: number[]) => values.reduce((all, one) => all + one, 0);
const overtime = (days: LaborDay[]) => overtimePays(days, rules).map((one) => one && one.double_cents + one.triple_cents);

test.each([
  ['6 days', week(6), [2_880_00, 480_00, 0, 0], 3_360_00],
  ['4 days', week(4), [1_920_00, 320_00, 0, 0], 2_240_00],
  ['6 days and 3 extra hours', week(6, { 2: extra('3') }), [2_880_00, 480_00, 360_00, 0], 3_720_00],
  ['6 days and 11 extra hours', week(6, { 1: extra('4'), 2: extra('4'), 3: extra('3') }), [2_880_00, 480_00, 1_440_00, 0], 4_800_00],
  ['6 days, one a worked holiday', week(6, { 3: { holiday: true } }), [2_880_00, 480_00, 0, 960_00], 4_320_00],
])('the table of the issue: %s', (_, days, parts, total) => {
  const pays = dayPays(days);
  const earned = pays.map((one) => one.day_cents);
  const got = [sum(earned), sum(restParts(earned)), sum(overtime(days).map(Number)), sum(pays.map((one) => one.holiday_cents))];
  expect(got).toEqual(parts);
  expect(sum(got)).toBe(total);
});

test('a day that crosses the limit is split, in order of date and not of arrival', () => {
  const days = [on(3, extra('4')), on(1, extra('3.5')), on(2, extra('3.5'))];
  expect(overtimePays(days, rules)).toEqual([{ double_cents: 240_00, triple_cents: 360_00 }, { double_cents: 420_00, triple_cents: 0 }, { double_cents: 420_00, triple_cents: 0 }]);
});

test('hours of two projects share the limit, and each one gets its own amount', () => {
  // The first of the two on Tuesday reaches 9 hours; the other one is all triple.
  expect(overtime([on(1, extra('6')), on(2, extra('3', { day_fraction: '0.5' })), on(2, extra('2', { day_fraction: '0.5' }))])).toEqual([720_00, 360_00, 360_00]);
});

test('the count starts again on Monday, in the middle of a period', () => {
  expect(overtime([on(6, extra('9')), on(7, extra('1')), on(8, extra('1'))])).toEqual([1_080_00, 180_00, 120_00]);
});

test('the captured rate counts only over the minimum', () => {
  const paid = (rate: number) => overtimePays([on(1, extra('10', { overtime_rate_cents: rate }))], rules)[0];
  expect(paid(50_00)).toEqual({ double_cents: 1_080_00, triple_cents: 180_00 });
  expect(paid(150_00)).toEqual({ double_cents: 1_350_00, triple_cents: 180_00 });
  expect(paid(200_00)).toEqual({ double_cents: 1_800_00, triple_cents: 200_00 });
});

test('the hour is not rounded before the hours are multiplied', () => {
  // $348.12 / 8 x 2 is $87.03; $348.13 gives $87.0325, so 4 hours are $348.13 and not $348.12.
  expect(overtime([on(1, extra('4', { daily_wage_cents: 348_13 }))])).toEqual([348_13]);
});

test('each day uses the rules in force, and there are none before the first ones', () => {
  expect(['2026-12-31', '2027-01-01', '2027-12-31', '2028-01-01'].map((date) => rulesOn([y2028, y2027], date))).toEqual([undefined, y2027, y2027, y2028]);
  // The hours of 2026 are not paid here and do not use up those of 2027, in the same week.
  expect(overtime([on(1, extra('5', { date: '2026-12-31' })), on(1, extra('9', { date: '2027-01-01' }))])).toEqual([undefined, 1_080_00]);
  expect(overtime([on(1, extra('10', { date: '2028-01-03' }))])).toEqual([1_200_00]);
});

test('the parts of the rest add up to a sixth of the total', () => {
  expect(restParts([100_00, 100_00, 100_00])).toEqual([16_67, 16_66, 16_67]);
  expect(restParts([1_440_00, 0, 480_00])).toEqual([240_00, 0, 80_00]);
  expect(restParts([])).toEqual([]);
});

test('a holiday pays the day once, and twice more what was worked', () => {
  const pay = (...days: Partial<LaborDay>[]) => dayPays(days.map((one) => on(1, one))).map((one) => [one.day_cents, one.holiday_cents]);
  expect(pay({ day_fraction: '0', holiday: true })).toEqual([[480_00, 0]]);
  expect(pay({ day_fraction: '1', holiday: true })).toEqual([[480_00, 960_00]]);
  expect(pay({ day_fraction: '0.5', holiday: true })).toEqual([[480_00, 480_00]]);
  expect(pay({ day_fraction: '0.5', holiday: true }, { day_fraction: '0.5', holiday: true })).toEqual([[240_00, 480_00], [240_00, 480_00]]);
  expect(pay({ day_fraction: '0', holiday: true }, { day_fraction: '0', holiday: true })).toEqual([[480_00, 0], [0, 0]]);
  expect(pay({ day_fraction: '0' })).toEqual([[0, 0]]);
  expect(pay({ day_fraction: '0.5' })).toEqual([[240_00, 0]]);
});

test('the minimum with the rest included rounds up, as in table C7', () => {
  expect([348_12, 401_60, 462_91].map((cents) => minimumWage(cents, true))).toEqual([406_14, 468_54, 540_07]);
  expect(minimumWage(401_60, false)).toBe(401_60);
});

test('a wage is compared with the minimum of its zone and with the one of its trade', () => {
  const check = (daily_wage_cents: number, rest_included: boolean, zone: 'general' | 'border' = 'general', trade?: string) => belowMinimum({ daily_wage_cents, rest_included, zone, trade }, y2027);
  expect(check(348_12, false)).toEqual({ general: false, trade: false });
  expect(check(348_11, false)).toEqual({ general: true, trade: false });
  expect(check(406_13, true)).toEqual({ general: true, trade: false });
  expect(check(350_00, false, 'general', 'mason')).toEqual({ general: false, trade: true });
  expect(check(468_54, true, 'general', 'mason')).toEqual({ general: false, trade: false });
  expect(check(410_00, false, 'border', 'mason')).toEqual({ general: true, trade: false });
  expect(check(350_00, false, 'general', 'unknown')).toEqual({ general: false, trade: false });
});

test('it warns only over each limit', () => {
  const codes = (days: LaborDay[], hours = '8') => laborWarnings(days.map((one) => ({ ...one, scheduled_hours: hours })), rules);
  expect(codes(week(4, { 1: extra('4'), 2: extra('4'), 3: extra('4'), 4: extra('1') }))).toEqual([]);
  expect(codes([on(1, extra('4.5', { day_fraction: '0.5' }))])).toEqual([{ code: 'overtime_day', date: '2027-01-04' }]);
  expect(codes([on(1, extra('2')), on(1, extra('2.5', { day_fraction: '0' }))])).toEqual([{ code: 'overtime_day', date: '2027-01-04' }, { code: 'work_day', date: '2027-01-04' }]);
  expect(codes([on(2, extra('3'))], '9.5')).toEqual([{ code: 'work_day', date: '2027-01-05' }]);
  expect(codes(week(5, { 1: extra('1'), 2: extra('1'), 3: extra('1'), 4: extra('1'), 5: extra('1') }))).toEqual([{ code: 'overtime_days', date: '2027-01-04' }]);
  expect(codes(week(4, { 1: extra('4'), 2: extra('4'), 3: extra('4'), 4: extra('1.5') }))).toEqual([{ code: 'overtime_week', date: '2027-01-04', most: 13 }]);
  expect(codes([on(1, extra('6', { date: '2026-12-31' }))])).toEqual([]);
  // The limit of a week that crosses the year is the one of the day that goes over it: 13 hours in 2027, 14 in 2028.
  const acrossYears = (first: string, second: string) => codes([on(1, extra(first, { date: '2027-12-31' })), on(1, extra(second, { date: '2028-01-01' }))]).filter(({ code }) => code === 'overtime_week');
  expect(acrossYears('13.5', '0')).toEqual([{ code: 'overtime_week', date: '2027-12-27', most: 13 }]);
  expect(acrossYears('10', '3.5')).toEqual([]);
});
