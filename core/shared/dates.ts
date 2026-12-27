// Project days are plain `YYYY-MM-DD` text: they are never converted between time zones.
const DAY = 86_400_000;

function parse(day: string): number {
  const time = Date.parse(`${day}T00:00:00Z`);
  if (Number.isNaN(time) || new Date(time).toISOString().slice(0, 10) !== day) throw new Error('INVALID_DATE');
  return time;
}

export function isDay(text: string): boolean {
  try {
    return parse(text) !== undefined;
  } catch {
    return false;
  }
}

/** Day of the calendar in a time zone at a given moment. */
export function todayIn(timezone: string, now: Date): string {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
  const part = (type: string) => parts.find((p) => p.type === type)!.value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}

export const addDays = (day: string, days: number): string => new Date(parse(day) + days * DAY).toISOString().slice(0, 10);

export const yearOf = (day: string): number => new Date(parse(day)).getUTCFullYear();

export const daysBetween = (from: string, to: string): number => (parse(to) - parse(from)) / DAY;

/** Monday to Saturday. */
export const isWorkday = (day: string): boolean => new Date(parse(day)).getUTCDay() !== 0;

/** The last day counts complete, in the time zone of the company. */
export const hasExpired = (lastDay: string, timezone: string, now: Date): boolean => daysBetween(lastDay, todayIn(timezone, now)) > 0;

const months = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

/** `5 ene 2026`. Uses its own month names, because each browser abbreviates them differently. */
export function formatDay(day: string): string {
  const date = new Date(parse(day));
  return `${date.getUTCDate()} ${months[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
}
