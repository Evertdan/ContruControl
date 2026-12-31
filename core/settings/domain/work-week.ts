import { yearOf } from '@/core/shared/dates';

export const weekDays = [
  ['monday_hours', 'Lunes'], ['tuesday_hours', 'Martes'], ['wednesday_hours', 'Miércoles'], ['thursday_hours', 'Jueves'], ['friday_hours', 'Viernes'], ['saturday_hours', 'Sábado'], ['sunday_hours', 'Domingo'],
] as const;
export type WeekHours = Record<(typeof weekDays)[number][0], string>;

/** The hours of the week, or nothing while the text of some day is not a number of hours. */
export function weekTotal(week: WeekHours): number | undefined {
  const texts = weekDays.map(([name]) => week[name]);
  if (!texts.every((text) => /^\d{1,2}(\.\d{1,2})?$/.test(text))) return undefined;
  // In hundredths: 8.1 + 8.2 has more decimals than it should.
  return texts.reduce((sum, text) => sum + Math.round(Number(text) * 100), 0) / 100;
}

export type WeekLimits = { limit: { hours: number; year: number }; next_limit: { hours: number; starts_on: string } | null };

/** The most hours that a week can have today, and the lower ones of the coming year. `rules` come by date. Before the first rule, that one is used. */
export function weekLimits(rules: { starts_on: string; week_hours: number }[], today: string): WeekLimits {
  const rule = rules.findLast((one) => one.starts_on <= today) ?? rules[0]!;
  const next = rules.find((one) => yearOf(one.starts_on) === yearOf(today) + 1 && one.week_hours < rule.week_hours);
  return { limit: { hours: rule.week_hours, year: Math.max(yearOf(today), yearOf(rule.starts_on)) }, next_limit: next ? { hours: next.week_hours, starts_on: next.starts_on } : null };
}
