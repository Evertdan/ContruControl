'use client';
import { useToday } from '@/components/navigation/today';
import { LoadProblem } from '@/components/ui/states';
import { useLoad } from '@/components/use-load';
import { rangeName, recentSpan } from '../asistencia/days';

type Totals = { totals: { full_days: number; half_days: number; holidays?: number; overtime_hours: string } };

/** What was worked in the same two weeks that "Ver su asistencia" opens with. No money. */
export function usePeriod(id: string) {
  const { from, to } = recentSpan(useToday());
  return { name: rangeName(from, to), ...useLoad<Totals>(`/api/attendance?employee_id=${id}&from=${from}&to=${to}`) };
}

export function PeriodSummary({ period: { name, status, data, reload } }: { period: ReturnType<typeof usePeriod> }) {
  if (!data) return status === undefined ? null : <LoadProblem status={status} title="No pudimos cargar su asistencia" onRetry={reload} />;
  return (
    <div className="cc-only-phone">
      <section className="cc-card" aria-labelledby="period">
        <h2 id="period">{name}</h2>
        <dl className="cc-facts">
          {[['Días completos', data.totals.full_days], ['Medios días', data.totals.half_days], ...(data.totals.holidays ? [['Festivos', data.totals.holidays]] : []), ['Horas extra', data.totals.overtime_hours]].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
        </dl>
      </section>
    </div>
  );
}
