import { daysBetween, formatDay, todayIn } from '@/core/shared/dates';

export type Clock = { now: Date; timezone: string };
const dayOf = (instant: string, { timezone }: Clock) => todayIn(timezone, new Date(instant));
const daysAgo = (instant: string, clock: Clock) => daysBetween(dayOf(instant, clock), todayIn(clock.timezone, clock.now));

/** When somebody was last here: `Hoy 13:40`, `Ayer 09:12` or `5 ene 2026`. */
export function lastAccess(instant: string | null, clock: Clock): string {
  if (!instant) return 'Todavía no entra';
  const days = daysAgo(instant, clock);
  if (days > 1) return formatDay(dayOf(instant, clock));
  const time = new Intl.DateTimeFormat('en-GB', { timeZone: clock.timezone, hour: '2-digit', minute: '2-digit' }).format(new Date(instant));
  return `${days === 1 ? 'Ayer' : 'Hoy'} ${time}`;
}

export function sentAgo(instant: string, clock: Clock): string {
  const days = daysAgo(instant, clock);
  return days > 1 ? `enviada hace ${days} días` : days === 1 ? 'enviada ayer' : 'enviada hoy';
}
