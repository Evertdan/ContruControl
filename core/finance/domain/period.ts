import { addDays, daysBetween } from '../../shared/dates.ts';

export type Period = { from: string; to: string };
const monthOf = (day: string) => Number(day.slice(0, 4)) * 12 + Number(day.slice(5, 7)) - 1;
const startOf = (month: number) => `${String(Math.floor(month / 12)).padStart(4, '0')}-${String((month % 12) + 1).padStart(2, '0')}-01`;

/** The whole month of a day. */
export const monthPeriod = (day: string): Period => ({ from: startOf(monthOf(day)), to: addDays(startOf(monthOf(day) + 1), -1) });

/** What to compare a period with: whole months go against the same number of months before, and other days, against as many days before. */
export function previousPeriod({ from, to }: Period): Period {
  const [first, last] = [monthOf(from), monthOf(to)];
  if (from === startOf(first) && addDays(to, 1) === startOf(last + 1)) return { from: startOf(first - (last - first + 1)), to: addDays(from, -1) };
  return { from: addDays(from, -(daysBetween(from, to) + 1)), to: addDays(from, -1) };
}
