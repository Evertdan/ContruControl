import { addDays, daysBetween } from '@/core/shared/dates';
import { dec, decimalText, divRound, mul } from '@/core/shared/money';
import type { DayFraction } from './attendance';

/** The amounts that the law changes each year, from the day they start. Only `minimum_cents` depends on the zone. */
export type LaborRules = {
  starts_on: string;
  /** Extra hours of a week that are paid double, and how many more it allows, at triple. */
  double_hours: number; triple_hours: number;
  minimum_cents: { general: number; border: number };
  trade_minimum_cents: Record<string, number>;
};
/** One line of the list of one worker, with the wage that it had. A date has several when the worker was in several projects. */
export type LaborDay = { date: string; day_fraction: DayFraction; holiday: boolean; daily_wage_cents: number; overtime_hours: string; overtime_rate_cents: number };

export const workDayHours = 8;
const byDate = (a: { date: string }, b: { date: string }) => a.date.localeCompare(b.date);
/** January 1, 2024 was a Monday. */
export const mondayOf = (day: string) => addDays('2024-01-01', Math.floor(daysBetween('2024-01-01', day) / 7) * 7);

/** The rules in force on a date, or nothing before the first ones. */
export const rulesOn = <Rule extends { starts_on: string }>(rules: Rule[], date: string): Rule | undefined =>
  rules.filter((one) => one.starts_on <= date).sort((a, b) => b.starts_on.localeCompare(a.starts_on))[0];

/** Some hours paid at the same number of times. The rate is what one hour is worth: only `amount_cents` is exact. */
export type OvertimePart = { hours: string; rate_cents: number; amount_cents: number };

/**
 * The extra hours of each day, split in double and triple. `days` holds whole weeks of one worker: every project, and also what was
 * already paid. The first hours of each week go double and the rest triple, by date; those of one date, in the order
 * they come. A day before the first rules has nothing here and does not use up the limit.
 */
export function overtimeParts(days: LaborDay[], rules: LaborRules[]): ({ double: OvertimePart; triple: OvertimePart } | undefined)[] {
  const used = new Map<string, bigint>();
  const pays = new Map<LaborDay, { double: OvertimePart; triple: OvertimePart }>();
  for (const day of [...days].sort(byDate)) {
    const rule = rulesOn(rules, day.date);
    if (!rule) continue;
    const week = mondayOf(day.date);
    const before = used.get(week) ?? 0n;
    const hours = dec(day.overtime_hours);
    const left = dec(String(rule.double_hours)) - before;
    const double = left <= 0n ? 0n : hours < left ? hours : left;
    used.set(week, before + hours);
    // The hour is wage / 8. It is divided at the end, so its cents are not rounded twice.
    const pay = (times: number, some: bigint) =>
      Number(divRound(BigInt(Math.max(day.daily_wage_cents * times, day.overtime_rate_cents * workDayHours)) * some, dec(String(workDayHours))));
    const part = (times: number, some: bigint) => ({ hours: decimalText(some), rate_cents: pay(times, dec('1')), amount_cents: pay(times, some) });
    pays.set(day, { double: part(2, double), triple: part(3, hours - double) });
  }
  return days.map((day) => pays.get(day));
}
/** Only what they are paid. */
export const overtimePays = (days: LaborDay[], rules: LaborRules[]) =>
  overtimeParts(days, rules).map((one) => one && { double_cents: one.double.amount_cents, triple_cents: one.triple.amount_cents });

/** Proposal 5 of issue #455: with half a holiday worked, the other half is paid as not worked. */
const unworkedOfHalfHoliday = 0.5;
const unworkedHoliday = (worked: number) => (worked === 0.5 ? unworkedOfHalfHoliday : Math.max(0, 1 - worked));

/**
 * What each line is paid without extra hours: the day, which counts for the rest, and what a worked holiday adds, which
 * does not. The part of a holiday that was not worked is paid once, by the first project that marked it.
 */
export function dayPays(days: LaborDay[]): { /** The days that `day_cents` is worth. */ paid_days: number; day_cents: number; holiday_cents: number }[] {
  return days.map((day) => {
    const wage = BigInt(day.daily_wage_cents);
    const same = days.filter((one) => one.date === day.date);
    const payer = same.find((one) => one.holiday);
    const worked = same.reduce((all, one) => all + Number(one.day_fraction), 0);
    const paid = Number(day.day_fraction) + (day === payer ? unworkedHoliday(worked) : 0);
    return { paid_days: paid, day_cents: Number(mul(wage, String(paid))), holiday_cents: payer ? Number(mul(2n * wage, day.day_fraction)) : 0 };
  });
}

/** The weekly rest, 1/6 of what was earned in days, split among those parts so that they add up to the cent. */
export function restParts(earned_cents: number[]): number[] {
  let earned = 0;
  let given = 0;
  return earned_cents.map((cents) => {
    earned += cents;
    const part = Number(divRound(BigInt(earned), 6n)) - given;
    given += part;
    return part;
  });
}

/** The lowest daily wage. With the rest included it is 7/6 and rounds up: less than that would be under the minimum. */
export const minimumWage = (minimum_cents: number, rest_included: boolean): number => (rest_included ? Math.ceil((minimum_cents * 7) / 6) : minimum_cents);

/** The general minimum of the zone or the one of the trade, when it is known and higher. */
export const minimumOf = (rules: LaborRules, zone: 'general' | 'border', trade: string | null): number => Math.max(rules.minimum_cents[zone], rules.trade_minimum_cents[trade ?? ''] ?? 0);

/** Whether a wage is under the general minimum of its zone, which is not saved, and under the one of its trade, which only warns. */
export function belowMinimum(one: { daily_wage_cents: number; rest_included: boolean; zone: 'general' | 'border'; trade?: string }, rules: LaborRules) {
  const under = (minimum_cents: number) => one.daily_wage_cents < minimumWage(minimum_cents, one.rest_included);
  return { general: under(rules.minimum_cents[one.zone]), trade: under(rules.trade_minimum_cents[one.trade ?? ''] ?? 0) };
}

/** What a day and a week can have before somebody is warned. The extra hours of a week are in the yearly table. */
export const warnOver = { overtime_day: 4, work_day: 12, overtime_days: 4 };
export type OvertimeLimits = Pick<LaborRules, 'starts_on' | 'double_hours' | 'triple_hours'>;
export type LaborWarning = { code: 'overtime_day' | 'work_day' | 'overtime_days' | 'overtime_week'; /** The day, or the Monday of the week. */ date: string; /** The extra hours that the week can have. */ most?: number };

/** What to warn about in whole weeks of one worker. Nothing here stops a list from being saved: what was worked is paid. */
export function laborWarnings(days: (Pick<LaborDay, 'date' | 'day_fraction' | 'overtime_hours'> & { /** Of a full day. */ scheduled_hours: string })[], rules: OvertimeLimits[]): LaborWarning[] {
  const warnings: LaborWarning[] = [];
  const dates = new Map<string, { extra: bigint; worked: bigint }>();
  for (const day of days.filter((one) => rulesOn(rules, one.date)).sort(byDate)) {
    const { extra, worked } = dates.get(day.date) ?? { extra: 0n, worked: 0n };
    const hours = dec(day.overtime_hours);
    dates.set(day.date, { extra: extra + hours, worked: worked + hours + mul(dec(day.scheduled_hours), day.day_fraction) });
  }
  const weeks = new Map<string, { extra: bigint; days: number; over?: number | undefined }>();
  for (const [date, { extra, worked }] of dates) {
    if (extra > dec(String(warnOver.overtime_day))) warnings.push({ code: 'overtime_day', date });
    if (worked > dec(String(warnOver.work_day))) warnings.push({ code: 'work_day', date });
    const rule = rulesOn(rules, date)!;
    const week = weeks.get(mondayOf(date));
    const total = (week?.extra ?? 0n) + extra;
    const most = rule.double_hours + rule.triple_hours;
    weeks.set(mondayOf(date), { extra: total, days: (week?.days ?? 0) + (extra > 0n ? 1 : 0), over: week?.over ?? (extra > 0n && total > dec(String(most)) ? most : undefined) });
  }
  for (const [date, week] of weeks) {
    if (week.days > warnOver.overtime_days) warnings.push({ code: 'overtime_days', date });
    if (week.over !== undefined) warnings.push({ code: 'overtime_week', date, most: week.over });
  }
  return warnings;
}
