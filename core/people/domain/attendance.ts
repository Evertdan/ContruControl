/** What each choice of the list is worth, in days. */
export const attendances = { '1': 'completo', '0.5': 'medio día', '0': 'falta' } as const;
export type DayFraction = keyof typeof attendances;

/** One line of the list. The version is the one that the person saw, or nothing when there was no list yet. */
export type Entry = { employee_id: string; version: number | null; day_fraction: DayFraction; overtime_hours: string; entry_time: string | null; exit_time: string | null; budget_category_id: string | null };

/** The list that somebody else saved, with who saved each different day and when. */
export type OtherList = { employees: { employee_id: string; name: string; saved: Omit<Entry, 'employee_id'> | null }[]; authors: Record<string, { name: string | null; at: string }> };

/** Why this worker cannot have that day, or nothing. `elsewhere` is what the other projects already have. */
export function dayProblem(name: string, asked: { day_fraction: DayFraction; overtime_hours: string }, elsewhere: string, paysOvertime: boolean): string | undefined {
  const extra = Number(asked.overtime_hours);
  if (Number(asked.day_fraction) + Number(elsewhere) > 1) return `${name} ya tiene ${elsewhere === '1' ? 'el día completo' : 'medio día'} en otra obra.`;
  if (extra > 0 && asked.day_fraction === '0') return `Marcaste falta a ${name}. Quita las horas extra.`;
  if (extra > 0 && !paysOvertime) return `${name} no cobra horas extra. Deja 0.`;
  return undefined;
}
