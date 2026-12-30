import Link from 'next/link';
import { Badge, type Tone } from '@/components/ui/badge';
import type { IconName } from '@/components/ui/icon';
import { DataTable } from '@/components/ui/table';
import { centsOf, formatMxn } from '@/core/shared/money';

export type Amounts = Record<'budget_cents' | 'spent_cents' | 'committed_cents' | 'available_cents', number>;
/** Without `id`, what was spent without saying in which line. */
export type Line = Amounts & { id: string | null; name: string; status: 'not_started' | 'on_track' | 'exhausted' | 'over' };

const shown: Record<Line['status'], { label: string; tone: Tone; icon: IconName }> = {
  not_started: { label: 'Sin iniciar', tone: 'neutral', icon: 'clock' },
  on_track: { label: 'En orden', tone: 'success', icon: 'check' },
  exhausted: { label: 'Agotada', tone: 'neutral', icon: 'file' },
  over: { label: 'Excedida', tone: 'error', icon: 'warning' },
};
export const money = (cents: number) => formatMxn(BigInt(cents));
/** As it is written in a field. */
export const plainMoney = (cents: number) => money(cents).replace('$', '');

export type Report = { project: { id: string; name: string }; lines: Line[]; totals: Amounts };
export type Category = { id: string; version: number; name: string; budget_cents: number };
/** With the amount that the person saw, so a change of somebody else is not lost. What is not an amount goes as it was written. */
export const adjustment = ({ version, budget_cents }: Category, typed: string, reason: string) => ({ version, budget_cents: centsOf(typed) ?? typed, previous_budget_cents: budget_cents, reason });
export const pathOf = (project: string, { id }: Pick<Line, 'id'>) => `/proyectos/${project}/presupuesto/${id ?? 'sin-partida'}`;

export function LineBadge({ status }: Pick<Line, 'status'>) {
  const { label, tone, icon } = shown[status];
  return <Badge tone={tone} icon={icon}>{label}</Badge>;
}

export function LineAmounts({ line, isDetail }: { line: Amounts; /** The screen of one line: what is left stands out. */ isDetail?: boolean }) {
  const facts = [[isDetail ? 'Presupuestado' : 'Presupuesto', line.budget_cents], ['Ejercido', line.spent_cents], ['Comprometido', line.committed_cents], ['Disponible', line.available_cents]] as const;
  return <dl className="cc-facts">{facts.map(([label, cents]) => <div key={label} className={isDetail && label === 'Disponible' ? 'cc-facts__total' : undefined}><dt>{label}</dt><dd className={cents < 0 ? 'cc-negative' : undefined}>{money(cents)}</dd></div>)}</dl>;
}

/** What was used of it, also what is ordered. */
export function Used({ line }: { line: Line }) {
  const used = line.spent_cents + line.committed_cents;
  const percent = line.budget_cents > 0 ? Math.min(100, Math.round((used * 100) / line.budget_cents)) : used > 0 ? 100 : 0;
  return <div className={`cc-progress${line.status === 'over' ? ' cc-progress--over' : ''}`}><progress aria-label={`Usado de ${line.name}`} aria-valuetext={`${percent}%`} max={100} value={percent} /></div>;
}

/** Every line with its amounts, on a desktop. */
export function BudgetTable({ id, data }: { id: string; data: Report }) {
  const amount = (key: keyof Amounts, header: string) => ({ key, header, numeric: true, total: money(data.totals[key]), cell: (one: Line) => <span className={one[key] < 0 ? 'cc-negative' : undefined}>{money(one[key])}</span> });
  return (
    <DataTable
      caption="Presupuesto por partida" rows={data.lines} rowKey={(one) => one.id ?? 'none'} empty={null}
      columns={[
        { key: 'name', header: 'Partida', total: 'Total', cell: (one) => <Link href={pathOf(id, one)}>{one.name}</Link> },
        amount('budget_cents', 'Presupuestado'), amount('spent_cents', 'Ejercido'), amount('committed_cents', 'Comprometido'), amount('available_cents', 'Disponible'),
        { key: 'status', header: 'Estado', cell: (one) => <LineBadge status={one.status} /> },
      ]}
    />
  );
}
