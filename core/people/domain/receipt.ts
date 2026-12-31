import { formatDay } from '@/core/shared/dates';
import { attendancePay } from '@/core/shared/money';
import { type LaborRules, rulesOn } from './labor';
import type { DayPay, HolidayPart } from './payroll';

export type ReceiptDay = { date: string; project_name: string; day_fraction: '0' | '0.5' | '1'; overtime_hours: string; daily_wage_cents: number; overtime_rate_cents: number; is_holiday?: boolean };
/** `12 días × $400.00`. A worker whose wage changed has one line for each wage. */
export type ReceiptLine = { kind: 'full' | 'half' | 'overtime' | 'holiday' | 'holiday_worked' | 'rest' | 'overtime_double' | 'overtime_triple' | 'overtime_difference'; quantity: string; rate_cents: number; amount_cents: number; /** Of a difference, the day that it corrects. */ date?: string; is_other_project?: true };

/** What the days are worth, line by line. Each day is rounded alone, as when it was calculated, so the lines add up to the gross. */
export function receiptLines(days: ReceiptDay[]): ReceiptLine[] {
  const lines = new Map<string, ReceiptLine & { hundredths: number }>();
  const add = (kind: ReceiptLine['kind'], hundredths: number, rate_cents: number, amount: bigint) => {
    const line = lines.get(`${kind} ${rate_cents}`) ?? { kind, quantity: '0', rate_cents, amount_cents: 0, hundredths: 0 };
    lines.set(`${kind} ${rate_cents}`, { ...line, hundredths: line.hundredths + hundredths, amount_cents: line.amount_cents + Number(amount) });
  };
  for (const { day_fraction: fraction, overtime_hours, daily_wage_cents, overtime_rate_cents } of days) {
    if (fraction !== '0') add(fraction === '1' ? 'full' : 'half', 100, daily_wage_cents, attendancePay({ fraction, wage: BigInt(daily_wage_cents), overtimeHours: '0', overtimeRate: 0n }));
    if (Number(overtime_hours) > 0) add('overtime', Math.round(Number(overtime_hours) * 100), overtime_rate_cents, attendancePay({ fraction: '0', wage: 0n, overtimeHours: overtime_hours, overtimeRate: BigInt(overtime_rate_cents) }));
  }
  const order = ['full', 'half', 'overtime'];
  return [...lines.values()].sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind)).map(({ hundredths, ...line }) => ({ ...line, quantity: String(hundredths / 100) }));
}

/**
 * What was missing of days that another receipt paid, one line for each. A day of another project than the one of the payroll
 * only says that: who reads it may not reach that project.
 */
export function differenceLines(by_law: DayPay[], projectId: string | null): ReceiptLine[] {
  const late = by_law.filter(({ difference_cents }) => difference_cents > 0).map((one) => ({ ...one, isOther: projectId !== null && one.project_id !== projectId }));
  const days = Map.groupBy(late.sort((a, b) => a.date.localeCompare(b.date) || Number(a.isOther) - Number(b.isOther)), ({ date, isOther }) => `${date} ${isOther}`);
  return [...days.values()].map((same) => {
    const amount_cents = same.reduce((all, one) => all + one.difference_cents, 0);
    return { kind: 'overtime_difference', quantity: '1', rate_cents: amount_cents, amount_cents, date: same[0]!.date, ...(same[0]!.isOther && { is_other_project: true }) };
  });
}
export const differenceName = ({ date, is_other_project }: ReceiptLine): string => `Diferencia del ${formatDay(date!)}${is_other_project ? ', otra obra' : ''}`;

/** How many holidays a pay has, or nothing: the ones that were not worked and the ones that were. */
export type Holidays = { unworked: string; worked: string };
export function holidaysOf(by_law: DayPay[]): Holidays | undefined {
  const count = (part: keyof Holidays) => String(by_law.reduce((all, { holiday }) => all + Number(holiday[part].days), 0));
  const holidays = { unworked: count('unworked'), worked: count('worked') };
  return holidays.unworked === '0' && holidays.worked === '0' ? undefined : holidays;
}
const countOf = (part: DayPay['double'] | HolidayPart): string => ('days' in part ? part.days : part.hours);

/**
 * The lines of a receipt that is closed now. The days before the first rules keep the lines of always, and `by_law` adds the holidays, the rest,
 * the extra hours at double and triple, and what was missing of others already paid. The rate of an hour is rounded; the amounts are not.
 */
export function receiptLinesByLaw(days: ReceiptDay[], by_law: DayPay[], rules: LaborRules[], projectId: string | null): ReceiptLine[] {
  const usual = receiptLines(days.map((one) => (rulesOn(rules, one.date) ? { ...one, overtime_hours: '0' } : one)));
  const rest = by_law.reduce((all, one) => all + one.rest_cents, 0);
  const extra = (kind: ReceiptLine['kind'], parts: (DayPay['double'] | HolidayPart)[]): ReceiptLine[] =>
    [...Map.groupBy(parts.filter((one) => Number(countOf(one)) > 0), ({ rate_cents }) => rate_cents)].map(([rate_cents, same]) => ({
      kind, quantity: String(same.reduce((all, one) => all + Math.round(Number(countOf(one)) * 100), 0) / 100), rate_cents, amount_cents: same.reduce((all, one) => all + one.amount_cents, 0),
    }));
  return [
    ...usual, ...extra('holiday', by_law.map(({ holiday }) => holiday.unworked)), ...extra('holiday_worked', by_law.map(({ holiday }) => holiday.worked)),
    ...(rest > 0 ? [{ kind: 'rest' as const, quantity: '1', rate_cents: rest, amount_cents: rest }] : []),
    ...extra('overtime_double', by_law.map(({ double }) => double)), ...extra('overtime_triple', by_law.map(({ triple }) => triple)),
    ...differenceLines(by_law, projectId),
  ];
}
