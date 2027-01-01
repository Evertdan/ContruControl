import { daysBetween, isWorkday } from '@/core/shared/dates';
import { hasLaw } from './attendance';
import { type LaborDay, type LaborWarning, laborWarnings, mondayOf, type OvertimeLimits, warnOver, workDayHours } from './labor';

/** What a list says about the hours of somebody in one project. */
export type WorkedDay = Pick<LaborDay, 'date' | 'day_fraction' | 'overtime_hours'>;
const names = ['monday_hours', 'tuesday_hours', 'wednesday_hours', 'thursday_hours', 'friday_hours', 'saturday_hours', 'sunday_hours'] as const;
/** The normal hours of each day in the company. */
export type Schedule = Record<(typeof names)[number], string>;

/** The hours of a full day. Where the company has none, like most Sundays, whoever worked did the day that the wage is for. */
export function scheduledHours(schedule: Schedule, date: string): string {
  const hours = schedule[names[daysBetween(mondayOf(date), date)]!];
  return Number(hours) > 0 ? hours : String(workDayHours);
}

/**
 * What to warn about in the lists of `here`. `all` has the whole weeks of that worker, from every project, and also `here`. What only
 * happened in another project is said there: nobody is warned here about a day that they may not see.
 */
export function warningsHere(all: WorkedDay[], here: WorkedDay[], schedule: Schedule, limits: OvertimeLimits[]): LaborWarning[] {
  const extra = here.filter((one) => Number(one.overtime_hours) > 0);
  return laborWarnings(all.map((one) => ({ ...one, scheduled_hours: scheduledHours(schedule, one.date) })), limits).filter(({ code, date }) =>
    code === 'overtime_day' ? extra.some((one) => one.date === date) : code === 'work_day' ? here.some((one) => one.date === date && one.day_fraction !== '0') : extra.some((one) => mondayOf(one.date) === date));
}

const listOf = (parts: string[]) => new Intl.ListFormat('es').format(parts);
/** `Pasa de 4 horas extra en el día y 13 horas extra en la semana.` With `nameOf`, for a whole week, it says which days. */
export function warningText(warnings: LaborWarning[], name?: string, nameOf?: (date: string) => string): string {
  const inDay = (code: LaborWarning['code']) => (nameOf ? `en un día (${listOf(warnings.filter((one) => one.code === code).map(({ date }) => nameOf(date)))})` : 'en el día');
  const texts: Record<LaborWarning['code'], (one: LaborWarning) => string> = {
    overtime_day: () => `${warnOver.overtime_day} horas extra ${inDay('overtime_day')}`, work_day: () => `${warnOver.work_day} horas de trabajo ${inDay('work_day')}`,
    overtime_days: () => `${warnOver.overtime_days} días con horas extra en la semana`, overtime_week: ({ most }) => `${most} horas extra en la semana`,
  };
  const codes = Object.keys(texts) as LaborWarning['code'][];
  return `${name ? `${name} pasa` : 'Pasa'} de ${listOf(codes.flatMap((code) => { const one = warnings.find((other) => other.code === code); return one ? [texts[code](one)] : []; }))}.`;
}

/** What a Sunday adds is not calculated yet, so somebody has to look at it. */
export const isSundayWorked = ({ date, day_fraction }: Pick<WorkedDay, 'date' | 'day_fraction'>): boolean => hasLaw(date) && !isWorkday(date) && day_fraction !== '0';
export const sundayNotice = 'Hay trabajo en domingo. Debe revisarlo el contador: lleva 25 % más y, si era el día de descanso, también un pago doble. La app no lo calcula.';
