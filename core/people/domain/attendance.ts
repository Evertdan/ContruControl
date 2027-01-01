/** What each choice of the list is worth, in days. */
export const attendances = { '1': 'completo', '0.5': 'medio día', '0': 'falta' } as const;
export type DayFraction = keyof typeof attendances;
/** The same choices in a holiday: whoever did not work it is paid the day. */
export const holidays: Record<DayFraction, string> = { '1': 'Festivo trabajado', '0.5': 'Festivo, medio día trabajado', '0': 'Festivo' };
/** `1 festivo trabajado`. Half a day has its own name: nobody says «0.5 festivos». */
export const workedHolidays = (quantity: string): string =>
  Number(quantity) === 0.5 ? 'Medio día festivo trabajado' : `${quantity} ${Number(quantity) === 1 ? 'festivo trabajado' : 'festivos trabajados'}`;
/** How the activity says it. */
export const dayText = ({ day_fraction, is_holiday }: { day_fraction: DayFraction; is_holiday?: boolean }): string => (is_holiday ? holidays[day_fraction].toLowerCase() : attendances[day_fraction]);
/** The first day that is paid by law: from here a list has holidays and anybody can have extra hours. */
export const firstLawDay = '2027-01-01';
export const hasLaw = (date: string): boolean => date >= firstLawDay;

/** One line of the list. The version is the one that the person saw, or nothing when there was no list yet. */
export type Entry = { employee_id: string; version: number | null; day_fraction: DayFraction; overtime_hours: string; entry_time: string | null; exit_time: string | null; budget_category_id: string | null; /** Missing in what an app from before 2027 captured: the server keeps what it has. */ is_holiday?: boolean };

/** The list that somebody else saved, with who saved each different day and when. */
export type OtherList = { employees: { employee_id: string; name: string; saved: Omit<Entry, 'employee_id'> | null }[]; authors: Record<string, { name: string | null; at: string }> };

/** Why this worker cannot have that day, or nothing. `elsewhere` is what the other projects already have. */
export function dayProblem(name: string, asked: { day_fraction: DayFraction; overtime_hours: string; is_holiday?: boolean }, elsewhere: string, paysOvertime: boolean): string | undefined {
  const extra = Number(asked.overtime_hours);
  if (Number(asked.day_fraction) + Number(elsewhere) > 1) return `${name} ya tiene ${elsewhere === '1' ? 'el día completo' : 'medio día'} en otra obra.`;
  if (extra > 0 && asked.day_fraction === '0') return `${asked.is_holiday ? `Marcaste que ${name} no trabajó el festivo` : `Marcaste falta a ${name}`}. Quita las horas extra.`;
  if (extra > 0 && !paysOvertime) return `${name} no cobra horas extra. Deja 0.`;
  return undefined;
}
