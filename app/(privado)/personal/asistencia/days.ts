import type { Tone } from '@/components/ui/badge';
import type { DayFraction } from '@/core/people/domain/attendance';
import { addDays, formatDay } from '@/core/shared/dates';

const weekdays = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
const weekdayOf = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay();
/** "Lun 19". */
export const dayName = (day: string): string => `${weekdays[weekdayOf(day)]} ${Number(day.slice(8))}`;
export const isSunday = (day: string): boolean => weekdayOf(day) === 0;
export const mondayOf = (day: string): string => addDays(day, -((weekdayOf(day) + 6) % 7));
/** "19 ene 2026 al 24 ene 2026". */
export const spanName = (from: string, to: string): string => `${formatDay(from)} al ${formatDay(to)}`;

export const fractions: Record<DayFraction, { tone: Tone; label: string }> = { '1': { tone: 'success', label: 'Completo' }, '0.5': { tone: 'warning', label: 'Medio' }, '0': { tone: 'error', label: 'Falta' } };
export const extraOf = (hours: string): string => (Number(hours) > 0 ? ` · ${hours} h extra` : '');
