import type { Tone } from '@/components/ui/badge';
import { type DayFraction, holidays } from '@/core/people/domain/attendance';
import { addDays, formatDay } from '@/core/shared/dates';

const weekdays = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
const weekdayOf = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay();
/** "Lun 19". */
export const dayName = (day: string): string => `${weekdays[weekdayOf(day)]} ${Number(day.slice(8))}`;
export const isSunday = (day: string): boolean => weekdayOf(day) === 0;
export const mondayOf = (day: string): string => addDays(day, -((weekdayOf(day) + 6) % 7));
/** "19 ene 2026 al 24 ene 2026". */
export const spanName = (from: string, to: string): string => `${formatDay(from)} al ${formatDay(to)}`;

const monthOf = (day: string): string => formatDay(day).split(' ')[1]!;
/** "Sáb 24 ene". */
export const fullDayName = (day: string): string => `${dayName(day)} ${monthOf(day)}`;
/** "Del 19 al 24 ene". */
export const rangeName = (from: string, to: string): string => `Del ${Number(from.slice(8))}${monthOf(from) === monthOf(to) ? '' : ` ${monthOf(from)}`} al ${Number(to.slice(8))} ${monthOf(to)}`;
/** The two weeks that the attendance of a worker opens with, like most pay periods. */
export const recentSpan = (today: string) => { const from = addDays(mondayOf(today), -7); return { from, to: addDays(from, 13) }; };

export const fractions: Record<DayFraction, { tone: Tone; label: string }> = { '1': { tone: 'success', label: 'Completo' }, '0.5': { tone: 'warning', label: 'Medio' }, '0': { tone: 'error', label: 'Falta' } };
/** A holiday has its own names. One that nobody worked is no absence. */
export const markOf = ({ day_fraction, is_holiday }: { day_fraction: DayFraction; is_holiday?: boolean }): { tone: Tone; label: string } =>
  is_holiday ? { tone: day_fraction === '0' ? 'info' : fractions[day_fraction].tone, label: holidays[day_fraction] } : fractions[day_fraction];
export const extraOf = (hours: string): string => (Number(hours) > 0 ? ` · ${hours} h extra` : '');
