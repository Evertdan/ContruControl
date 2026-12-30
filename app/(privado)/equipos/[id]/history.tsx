'use client';
import Link from 'next/link';
import { useState } from 'react';
import { SelectField } from '@/components/ui/field';
import { LoadMore } from '@/components/ui/load-more';
import { LoadingList, LoadProblem } from '@/components/ui/states';
import { DataTable } from '@/components/ui/table';
import { useList } from '@/components/use-list';
import { formatDay } from '@/core/shared/dates';
import { money } from '../../finanzas/movement-status';
import { type Equipment, meterOf } from '../equipment';

type EventType = 'usage' | 'fuel' | 'failure' | 'maintenance' | 'assignment';
/** What it cost only comes for who sees costs. */
type Line = {
  id: string; type: EventType; occurred_on: string; until_on: string | null; author: string | null; project: string | null; is_elsewhere: boolean; hours: string | null; liters: string | null; meter_value: string | null; description: string | null;
  resolution: string | null; photo_count: number; cost_cents?: number; expense?: { id: string; folio: string; status: string } | null;
};
const types: Record<EventType, string> = { usage: 'Uso', fuel: 'Combustible', failure: 'Falla', maintenance: 'Servicio', assignment: 'Asignación' };
const waits: Record<string, string> = { pending: 'por aprobar', rejected: 'rechazado', cancelled: 'cancelado' };
const said = ({ type, hours, liters, description, resolution, project, is_elsewhere, until_on }: Line): string => {
  if (type === 'usage') return [`${hours} h`, project].filter(Boolean).join(' · ');
  if (type === 'fuel') return [`${liters} L`, project].filter(Boolean).join(' · ');
  if (type === 'assignment') return [project ?? (is_elsewhere ? 'Otra obra' : 'Sin obra'), until_on && `hasta el ${formatDay(until_on)}`].filter(Boolean).join(' · ');
  return [description, type === 'failure' && (resolution ? `Reparada: ${resolution}` : 'Sin resolver')].filter(Boolean).join(' · ');
};

/** Its work, fuel, failures, services and places, the latest first. */
export function History({ equipment }: { equipment: Equipment }) {
  const [type, setType] = useState('');
  const { status, rows, first, reload, next } = useList<Line, undefined, { spent_this_month_cents?: number }>(`/api/equipment/${equipment.id}/events`, { type });
  const spent = first?.spent_this_month_cents;
  return (
    <section className="cc-card cc-section" aria-labelledby="history">
      <h2 id="history">Historial</h2>
      {spent !== undefined && <div className="cc-only-phone"><p>Gasto de este mes: <strong>{money(spent)}</strong> en combustible, servicios y reparaciones aprobados.</p></div>}
      <SelectField label="Mostrar" value={type} onChange={(event) => setType(event.target.value)}>
        <option value="">Todo</option>
        {Object.entries(types).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </SelectField>
      {status === undefined && <LoadingList label="Cargando el historial" />}
      {status !== undefined && !rows && <LoadProblem status={status} title="No pudimos cargar el historial" onRetry={reload} />}
      {rows && (
        <DataTable
          caption="Historial del equipo" rows={rows} rowKey={({ id }) => id} empty="Aquí aparece lo que registres de este equipo."
          columns={[
            { key: 'day', header: 'Fecha', cell: ({ occurred_on }) => formatDay(occurred_on) },
            { key: 'type', header: 'Tipo', cell: (one) => types[one.type] },
            { key: 'what', header: 'Detalle', cell: (one) => <>{said(one)}<span className="cc-note cc-block">{[one.meter_value && meterOf(one.meter_value, equipment), one.author, one.photo_count > 0 && (one.photo_count === 1 ? '1 foto' : `${one.photo_count} fotos`)].filter(Boolean).join(' · ')}</span></> },
            ...(spent === undefined ? [] : [{ key: 'cost', header: 'Costo', numeric: true, cell: (one: Line) => <Cost line={one} /> }]),
          ]}
        />
      )}
      <LoadMore {...next} />
    </section>
  );
}

function Cost({ line: { cost_cents = 0, expense } }: { line: Line }) {
  if (!expense) return money(cost_cents);
  const wait = waits[expense.status];
  return <>{money(cost_cents)}<Link className="cc-block" href={`/finanzas/${expense.id}`}>{expense.folio}{wait && `, ${wait}`}</Link></>;
}
