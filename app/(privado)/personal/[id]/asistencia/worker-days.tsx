'use client';
import { useToday } from '@/components/navigation/today';
import { useState } from 'react';
import { Screen } from '@/components/navigation/screen';
import { Button } from '@/components/ui/button';
import { Icon, type IconName } from '@/components/ui/icon';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { useLoad } from '@/components/use-load';
import type { DayFraction } from '@/core/people/domain/attendance';
import { addDays } from '@/core/shared/dates';
import { fullDayName, markOf, rangeName, recentSpan } from '../../asistencia/days';

const icons: Record<DayFraction, IconName> = { '1': 'check', '0.5': 'clock', '0': 'close' };
const hoursOf = (hours: string) => (Number(hours) === 1 ? '1 hora' : `${Number(hours)} horas`);

type Days = { name: string; work_hours: string; totals: { full_days: number; half_days: number; absences: number; holidays?: number; overtime_hours: string }; days: { date: string; project_id: string; project_name: string; day_fraction: DayFraction; overtime_hours: string; is_holiday?: boolean }[] };

/** Two weeks at a time, like most pay periods. */
export function WorkerDays({ id }: { id: string }) {
  const today = useToday();
  const [from, setFrom] = useState(() => recentSpan(today).from);
  const to = addDays(from, 13);
  const { status, data, reload } = useLoad<Days>(`/api/attendance?employee_id=${id}&from=${from}&to=${to}`);
  const isShared = new Set(data?.days.map(({ project_id }) => project_id)).size > 1;
  return (
    <Screen title="Asistencia" subtitle={data?.name} back={`/personal/${id}`} needs="attendance.read">
      <div className="cc-row">
        <Button variant="secondary" onClick={() => setFrom(addDays(from, -14))}>Anteriores</Button>
        <Button variant="secondary" disabled={addDays(from, 14) > today} onClick={() => setFrom(addDays(from, 14))}>Siguientes</Button>
      </div>
      {status === undefined && <LoadingList label="Cargando la asistencia" />}
      {status === 404 && <Message title="No encontramos a este trabajador" detail="Vuelve a la lista para elegir otro." />}
      {status !== undefined && status !== 404 && !data && <LoadProblem status={status} title="No pudimos cargar la asistencia" onRetry={reload} />}
      {data && (
        <>
          <section className="cc-card" aria-label="Totales">
            <dl className="cc-facts">
              {[['Días completos', data.totals.full_days], ['Medios días', data.totals.half_days], ['Faltas', data.totals.absences], ...(data.totals.holidays ? [['Festivos', data.totals.holidays]] : []), ['Horas extra', data.totals.overtime_hours]].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
            </dl>
          </section>
          <section className="cc-card cc-list" aria-labelledby="days">
            <h2 id="days">{rangeName(from, to)}</h2>
            {data.days.length === 0 ? <Message title="Sin lista en esas fechas" detail="Aquí verás cada día en que se pasó lista." /> : (
              <ul>
                {data.days.toReversed().map((one) => {
                  const { tone, label } = markOf(one);
                  // A full day is as long as the shift of the worker; the others are called by their name.
                  const worked = one.is_holiday ? label : one.day_fraction === '1' ? hoursOf(data.work_hours) : one.day_fraction === '0.5' ? 'Medio día' : label;
                  const extra = Number(one.overtime_hours) > 0 ? ` · ${one.overtime_hours} extra` : '';
                  return (
                    <li key={`${one.date}:${one.project_id}`}>
                      <span role="img" aria-label={label} className={`cc-day__mark cc-tone--${tone}`}><Icon name={one.is_holiday && one.day_fraction === '0' ? 'check' : icons[one.day_fraction]} /></span>
                      <div className="cc-grow"><strong>{fullDayName(one.date)}</strong><span className="cc-note cc-block">{worked}{extra}</span>{isShared && <span className="cc-note cc-block">{one.project_name}</span>}</div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </>
      )}
    </Screen>
  );
}
