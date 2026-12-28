import { formatDay } from '../../shared/dates.ts';
import { calendarPeriod, type Period } from './period.ts';

const months = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
/** "de enero 2026", "de 2026" or "del 5 ene 2026 al 10 feb 2026", to go after a noun. */
export function periodName({ from, to }: Period): string {
  const is = (span: 'month' | 'year') => { const whole = calendarPeriod(span, from); return whole.from === from && whole.to === to; };
  if (is('month')) return `de ${months[Number(from.slice(5, 7)) - 1]} ${from.slice(0, 4)}`;
  if (is('year')) return `de ${from.slice(0, 4)}`;
  return from === to ? `del ${formatDay(from)}` : `del ${formatDay(from)} al ${formatDay(to)}`;
}
