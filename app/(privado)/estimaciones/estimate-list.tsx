'use client';
import Link from 'next/link';
import { useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Icon } from '@/components/ui/icon';
import { LoadMore } from '@/components/ui/load-more';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { type Column, DataTable } from '@/components/ui/table';
import { useList } from '@/components/use-list';
import { formatDay } from '@/core/shared/dates';
import { type EstimateStatus, money, statuses } from './estimate';

type Listed = { id: string; folio: string | null; status: EstimateStatus; project_name: string; client_name: string; issue_date: string; due_date: string; /** Not for a resident. */ total_cents?: number; is_overdue: boolean };
type Counts = Record<EstimateStatus, number>;
const filters: [EstimateStatus | '', string][] = [['', 'Todas'], ['draft', 'Borradores'], ['sent', 'Por firmar'], ['approved', 'Por cobrar'], ['paid', 'Pagadas'], ['rejected', 'Rechazadas'], ['cancelled', 'Canceladas']];

const stateOf = ({ status, is_overdue }: Listed) => (is_overdue ? { tone: 'error', icon: 'warning', label: 'Vencida' } as const : statuses[status]);
function State(one: Listed) {
  const { tone, icon, label } = stateOf(one);
  return <Badge tone={tone} icon={icon}>{label}</Badge>;
}
const folio = (one: Listed) => one.folio ?? 'Sin folio';
/** Until it is approved there is nothing to collect, so its date is not a due date yet. */
const due = ({ status, is_overdue, due_date }: Listed) => (status === 'approved' ? `${is_overdue ? 'venció' : 'vence'} el ${formatDay(due_date)}` : undefined);

/** Every one, or those of a project. */
export function EstimateList({ q = '', projectId = '' }: { q?: string; projectId?: string }) {
  const [state, setState] = useState<EstimateStatus | ''>('');
  const { status, rows, first, reload, next } = useList<Listed, undefined, { counts: Counts }>('/api/estimates', { q, project_id: projectId, status: state });
  const seesMoney = rows?.some(({ total_cents }) => total_cents !== undefined);
  const columns: (Column<Listed> | false | undefined)[] = [
    { key: 'folio', header: 'Folio', cell: (one) => <Link href={`/estimaciones/${one.id}`}>{folio(one)}</Link> },
    !projectId && { key: 'work', header: 'Obra', cell: (one) => one.project_name },
    { key: 'issued', header: 'Emitida', cell: (one) => formatDay(one.issue_date) },
    seesMoney && { key: 'total', header: 'Total con IVA', numeric: true, cell: (one) => money(one.total_cents) },
    { key: 'due', header: 'Vence', cell: (one) => (one.status === 'approved' || one.status === 'paid' ? formatDay(one.due_date) : 'Sin aprobar') },
    { key: 'status', header: 'Estado', cell: State },
  ];
  return (
    <>
      <div className="cc-pills" role="group" aria-label="Estado">
        {filters.map(([value, label]) => <button key={value} type="button" className="cc-pill" aria-pressed={value === state} onClick={() => setState(value)}>{label}{value && first && first.counts[value] > 0 && ` (${first.counts[value]})`}</button>)}
      </div>
      {status === undefined && <LoadingList label="Cargando las estimaciones" />}
      {status !== undefined && !rows && <LoadProblem status={status} title="No pudimos cargar las estimaciones" onRetry={reload} />}
      {rows?.length === 0 && (q || state ? <Message title="Ninguna estimación coincide" detail="Prueba con otra búsqueda o elige otro estado." /> : <Message title="Aún no hay estimaciones" detail="Crea la primera con el avance de la obra." />)}
      {rows && rows.length > 0 && (
        <>
          <ul className="cc-links cc-only-phone" aria-label="Estimaciones">
            {rows.map((one) => (
              <li key={one.id}>
                <Link href={`/estimaciones/${one.id}`}>
                  <span className={`cc-list__icon cc-tone--${stateOf(one).tone}`}><Icon name="receipt" size={24} /></span>
                  <span><strong>{folio(one)}</strong><span className="cc-note cc-block">{[!projectId && one.project_name, due(one) ?? formatDay(one.issue_date)].filter(Boolean).join(' · ')}</span><State {...one} /></span>
                  {one.total_cents !== undefined && <strong>{money(one.total_cents)}</strong>}
                  <Icon name="chevron" />
                </Link>
              </li>
            ))}
          </ul>
          <section className="cc-card cc-only-desktop"><DataTable caption="Lista" rows={rows} rowKey={(one) => one.id} empty={null} columns={columns.filter((one) => one !== false && one !== undefined)} /></section>
          <LoadMore {...next} />
        </>
      )}
    </>
  );
}
