import { formatMxn } from '@/core/shared/money';
import type { Worker } from '../worker';
import { laterNote, owedOf, riseNote, type useBalance } from './owed';
import type { usePeriod } from './period-summary';

const money = (cents: number) => formatMxn(BigInt(cents));
const count = (total: number | string, one: string, many: string) => `${total} ${Number(total) === 1 ? one : many}`;
type Props = { worker: Worker; period: ReturnType<typeof usePeriod>; balance?: ReturnType<typeof useBalance> | undefined };

/** The desktop says in one card what the phone says in several. Each figure only when the server sent it. */
export function Figures({ worker: { daily_wage_cents, overtime_rate_cents }, period, balance }: Props) {
  const totals = period.data?.totals;
  const figures: [label: string, value: string | number, note: string][] = [];
  if (daily_wage_cents !== undefined) figures.push(['Sueldo por día', money(daily_wage_cents), overtime_rate_cents ? `Hora extra ${money(overtime_rate_cents)}` : 'Hora extra según la ley']);
  if (totals) {
    const extra = Number(totals.overtime_hours) > 0 ? `, ${count(totals.overtime_hours, 'hora extra', 'horas extra')}` : '';
    figures.push([`Días ${period.name.replace('Del', 'del')}`, totals.full_days + totals.half_days / 2, `${count(totals.full_days, 'completo', 'completos')}, ${count(totals.half_days, 'medio', 'medios')}${totals.holidays ? `, ${count(totals.holidays, 'festivo', 'festivos')}` : ''}${extra}`]);
  }
  if (balance?.data) {
    const { owed, later } = owedOf(balance.data);
    const notes = [`Días sin pagar ${money(balance.data.earned_cents)}, adelantos por descontar ${money(balance.data.pending_cents - later)}.`, laterNote(later), riseNote(balance.data)];
    figures.push([owed < 0 ? 'Te debe' : 'Por pagar', money(Math.abs(owed)), notes.filter(Boolean).join(' ')]);
  }
  if (figures.length === 0) return null;
  return (
    <div className="cc-only-desktop">
      <div className="cc-card cc-figures cc-money">
        {figures.map(([label, value, note]) => (
          <div key={label} role="region" aria-label={label}>
            <p className="cc-note">{label}</p>
            <p><strong className="cc-amount">{value}</strong></p>
            <p className="cc-note">{note}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
