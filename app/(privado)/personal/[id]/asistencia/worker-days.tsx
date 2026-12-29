'use client';
import { useState } from 'react';
import { Screen } from '@/components/navigation/screen';
import { Button } from '@/components/ui/button';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { useLoad } from '@/components/use-load';
import type { DayFraction } from '@/core/people/domain/attendance';
import { addDays, todayIn } from '@/core/shared/dates';
import { dayName, extraOf, fractions, mondayOf, spanName } from '../../asistencia/days';

type Days = { name: string; totals: { full_days: number; half_days: number; absences: number; overtime_hours: string }; days: { date: string; project_id: string; project_name: string; day_fraction: DayFraction; overtime_hours: string }[] };

/** Two weeks at a time, like most pay periods. */
export function WorkerDays({ id }: { id: string }) {
  const [today] = useState(() => todayIn(Intl.DateTimeFormat().resolvedOptions().timeZone, new Date()));
  const [from, setFrom] = useState(() => addDays(mondayOf(today), -7));
  const to = addDays(from, 13);
  const { status, data, reload } = useLoad<Days>(`/api/attendance?employee_id=${id}&from=${from}&to=${to}`);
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
          <section className="cc-card" aria-labelledby="totals">
            <h2 id="totals">{spanName(from, to)}</h2>
            <dl className="cc-facts">
              {[['Días completos', data.totals.full_days], ['Medios días', data.totals.half_days], ['Faltas', data.totals.absences], ['Horas extra', data.totals.overtime_hours]].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
            </dl>
          </section>
          {data.days.length === 0 ? <Message title="Sin lista en esas fechas" detail="Aquí verás cada día en que se pasó lista." /> : (
            <section className="cc-card cc-list" aria-label="Días">
              <ul>
                {data.days.toReversed().map((one) => (
                  <li key={`${one.date}:${one.project_id}`}>
                    <div className="cc-grow"><strong>{dayName(one.date)}</strong><span className="cc-note cc-block">{one.project_name}</span></div>
                    <span className={`cc-day__mark cc-tone--${fractions[one.day_fraction].tone}`}>{fractions[one.day_fraction].label}{extraOf(one.overtime_hours)}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </Screen>
  );
}
