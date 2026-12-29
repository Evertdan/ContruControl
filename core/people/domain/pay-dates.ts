import { addDays } from '@/core/shared/dates';

export type Span = { starts_on: string; ends_on: string };
const mondayOf = (day: string) => addDays(day, -((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7));
/** From the 1st to the 15th, or from the 16th to the end of the month. */
const fortnightOf = (day: string): Span => {
  const month = day.slice(0, 8);
  if (day <= `${month}15`) return { starts_on: `${month}01`, ends_on: `${month}15` };
  return { starts_on: `${month}16`, ends_on: addDays(`${addDays(`${month}01`, 31).slice(0, 8)}01`, -1) };
};

/** The periods that are usually paid. One that has not ended goes up to today, because the days ahead have no list. */
export function paySpans(today: string): { label: string; span: Span }[] {
  const upToToday = ({ starts_on, ends_on }: Span) => ({ starts_on, ends_on: ends_on > today ? today : ends_on });
  const monday = mondayOf(today);
  const fortnight = fortnightOf(today);
  return [
    { label: 'Esta semana', span: upToToday({ starts_on: monday, ends_on: addDays(monday, 6) }) },
    { label: 'Semana pasada', span: { starts_on: addDays(monday, -7), ends_on: addDays(monday, -1) } },
    { label: 'Esta quincena', span: upToToday(fortnight) },
    { label: 'Quincena pasada', span: fortnightOf(addDays(fortnight.starts_on, -1)) },
  ];
}
