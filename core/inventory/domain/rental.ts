import { daysBetween } from '@/core/shared/dates';
import { formatMxn } from '@/core/shared/money';

export type RatePeriod = 'day' | 'week' | 'month';

/** Whole periods from one day to another: one that began counts complete. The day when a period ends does not begin the next one, and there is always one. */
export function wholePeriods(period: RatePeriod, from: string, to: string): number {
  const days = daysBetween(from, to);
  if (days < 0) throw new Error('INVALID_RANGE');
  if (period !== 'month') return Math.max(1, Math.ceil(days / (period === 'week' ? 7 : 1)));
  // A month without the first day ends on its last one, which is never after it.
  const months = (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + Number(to.slice(5, 7)) - Number(from.slice(5, 7));
  return Math.max(1, months + (to.slice(8) > from.slice(8) ? 1 : 0));
}

const names: Record<RatePeriod, [string, string]> = { day: ['día', 'días'], week: ['semana', 'semanas'], month: ['mes', 'meses'] };
const pesos = (cents: bigint) => formatMxn(cents).replace(/\.00$/, '');

/** What some periods cost, with the calculation as it is shown: `2 semanas × $500 = $1,000`. */
function chargeOf(period: RatePeriod, rateCents: number, count: number) {
  const cents = BigInt(rateCents) * BigInt(count);
  return { amount: pesos(cents).slice(1), text: `${count} ${names[period][count === 1 ? 0 : 1]} × ${pesos(BigInt(rateCents))} = ${pesos(cents)}` };
}

export const rentalCharge = (period: RatePeriod, rateCents: number, from: string, to: string) => chargeOf(period, rateCents, wholePeriods(period, from, to));

/** Only the periods beyond the ones that were agreed, so no day is charged twice. Nothing when it came back within them. */
export function lateCharge(period: RatePeriod, rateCents: number, from: string, agreed: string, returned: string) {
  const extra = wholePeriods(period, from, returned) - wholePeriods(period, from, agreed);
  return extra > 0 ? chargeOf(period, rateCents, extra) : undefined;
}
