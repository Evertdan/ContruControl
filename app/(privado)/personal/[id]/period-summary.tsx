'use client';
import { useState } from 'react';
import { LoadProblem } from '@/components/ui/states';
import { useLoad } from '@/components/use-load';
import { todayIn } from '@/core/shared/dates';
import { rangeName, recentSpan } from '../asistencia/days';

type Totals = { totals: { full_days: number; half_days: number; overtime_hours: string } };

/** What was worked in the same two weeks that "Ver su asistencia" opens with. No money. */
export function PeriodSummary({ id }: { id: string }) {
  const [{ from, to }] = useState(() => recentSpan(todayIn(Intl.DateTimeFormat().resolvedOptions().timeZone, new Date())));
  const { status, data, reload } = useLoad<Totals>(`/api/attendance?employee_id=${id}&from=${from}&to=${to}`);
  if (!data) return status === undefined ? null : <LoadProblem status={status} title="No pudimos cargar su asistencia" onRetry={reload} />;
  return (
    <section className="cc-card" aria-labelledby="period">
      <h2 id="period">{rangeName(from, to)}</h2>
      <dl className="cc-facts">
        {[['Días completos', data.totals.full_days], ['Medios días', data.totals.half_days], ['Horas extra', data.totals.overtime_hours]].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
      </dl>
    </section>
  );
}
