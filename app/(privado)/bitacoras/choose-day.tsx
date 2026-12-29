'use client';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Sheet } from '@/components/ui/sheet';
import { useLoad } from '@/components/use-load';
import { addDays, formatDay, todayIn } from '@/core/shared/dates';

const weekdays = [['L', 'Lunes'], ['M', 'Martes'], ['M', 'Miércoles'], ['J', 'Jueves'], ['V', 'Viernes'], ['S', 'Sábado'], ['D', 'Domingo']] as const;
const nameOf = (first: string) => new Intl.DateTimeFormat('es-MX', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${first}T00:00:00Z`));
const firstOf = (day: string) => `${day.slice(0, 7)}-01`;

type Props = { projectId: string; day: string; onChoose: (day: string) => void; onClose: () => void };
/** A month with a mark on each day that has a log. */
export function ChooseDay({ projectId, day, onChoose, onClose }: Props) {
  const [today] = useState(() => todayIn(Intl.DateTimeFormat().resolvedOptions().timeZone, new Date()));
  const [first, setFirst] = useState(() => firstOf(day || today));
  const last = addDays(firstOf(addDays(first, 31)), -1);
  const marked = new Set(useLoad<{ data: { log_date: string }[] }>(`/api/daily-logs?project_id=${projectId}&from=${first}&to=${last}&limit=100`).data?.data.map(({ log_date }) => log_date));
  const blanks = (new Date(`${first}T00:00:00Z`).getUTCDay() + 6) % 7;
  const cells = [...Array.from({ length: blanks }, () => undefined), ...Array.from({ length: Number(last.slice(8)) }, (_, place) => addDays(first, place))];
  return (
    <Sheet open title="Elegir fecha" onClose={onClose}>
      <div className="cc-split">
        <Button variant="icon" aria-label="Mes anterior" onClick={() => setFirst(firstOf(addDays(first, -1)))}><Icon name="back" /></Button>
        <strong role="status">{nameOf(first)}</strong>
        <Button variant="icon" aria-label="Mes siguiente" disabled={last >= today} onClick={() => setFirst(addDays(last, 1))}><Icon name="chevron" /></Button>
      </div>
      <table className="cc-month">
        <thead><tr>{weekdays.map(([short, name]) => <th key={name} scope="col" abbr={name}>{short}</th>)}</tr></thead>
        <tbody>
          {Array.from({ length: Math.ceil(cells.length / 7) }, (_, week) => (
            <tr key={week}>
              {Array.from({ length: 7 }, (_none, place) => cells[week * 7 + place]).map((one, place) => (
                <td key={place}>{one && <button type="button" disabled={one > today} aria-pressed={one === day} data-marked={marked.has(one)} aria-label={`${formatDay(one)}${marked.has(one) ? ', con bitácora' : ''}`} onClick={() => onChoose(one)}>{Number(one.slice(8))}</button>}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="cc-note">El punto marca los días con bitácora.</p>
    </Sheet>
  );
}
