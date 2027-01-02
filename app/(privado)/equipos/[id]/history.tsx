'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useMember } from '@/components/navigation/member';
import { momentName } from '@/components/offline/describe';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { SelectField } from '@/components/ui/field';
import type { IconName } from '@/components/ui/icon';
import { LoadMore } from '@/components/ui/load-more';
import { LoadingList, LoadProblem } from '@/components/ui/states';
import { DataTable } from '@/components/ui/table';
import { useList } from '@/components/use-list';
import { formatDay } from '@/core/shared/dates';
import { permissions } from '@/core/shared/permissions';
import { money } from '../../finanzas/movement-status';
import { Thumb } from '../../inventario/photos';
import { type Equipment, meterOf } from '../equipment';
import { VoidUse } from './void-use';

type EventType = 'usage' | 'fuel' | 'failure' | 'maintenance' | 'assignment';
/** What it cost only comes for who sees costs. */
type Line = {
  id: string; type: EventType; occurred_on: string; until_on: string | null; author: string | null; project: string | null; is_elsewhere: boolean; hours: string | null; liters: string | null; meter_value: string | null; description: string | null;
  resolution: string | null; photo_count: number; cost_cents?: number; expense?: { id: string; folio: string; status: string } | null;
  voided_at: string | null; voider: string | null; void_reason: string | null; is_last_use: boolean; is_superseded?: boolean;
};
const types: Record<EventType, string> = { usage: 'Uso', fuel: 'Combustible', failure: 'Falla', maintenance: 'Servicio', assignment: 'Asignación' };
const icons: Record<EventType, IconName> = { usage: 'clock', fuel: 'machine', failure: 'warning', maintenance: 'machine', assignment: 'building' };
const waits: Record<string, string> = { pending: 'por aprobar', rejected: 'rechazado', cancelled: 'cancelado' };
const said = ({ type, hours, liters, description, resolution, project, is_elsewhere, until_on }: Line): string => {
  if (type === 'usage') return [`${hours} h`, project].filter(Boolean).join(' · ');
  if (type === 'fuel') return [`${liters} L`, project].filter(Boolean).join(' · ');
  if (type === 'assignment') return [project ?? (is_elsewhere ? 'Otra obra' : 'Sin obra'), until_on && `hasta el ${formatDay(until_on)}`].filter(Boolean).join(' · ');
  return [description, type === 'failure' && (resolution ? `Reparada: ${resolution}` : 'Sin resolver')].filter(Boolean).join(' · ');
};

/** Its work, fuel, failures, services and places, the latest first. */
export function History({ equipment, onChange }: { equipment: Equipment; onChange: () => void }) {
  const canVoid = Boolean(permissions['equipment.void_use'][useMember().organization.role]) && !equipment.archived_at;
  const [voiding, setVoiding] = useState<Line>();
  const [type, setType] = useState('');
  const { status, rows, first, reload, next } = useList<Line, undefined, { spent_this_month_cents?: number }>(`/api/equipment/${equipment.id}/events`, { type });
  const spent = first?.spent_this_month_cents;
  const noteOf = (one: Line) => [one.meter_value && meterOf(one.meter_value, equipment), one.author, one.photo_count > 0 && (one.photo_count === 1 ? '1 foto' : `${one.photo_count} fotos`)].filter(Boolean).join(' · ');
  const more = (one: Line) => <><Voided line={one} />{one.is_superseded && <span className="cc-block"><Badge tone="neutral" icon="close">Sustituida</Badge><span className="cc-note cc-block">Después se registró otra asignación desde un día anterior.</span></span>}{canVoid && one.is_last_use && <span className="cc-block"><Button variant="tertiary" aria-label={`Anular el uso del ${formatDay(one.occurred_on)}`} onClick={() => setVoiding(one)}>Anular uso</Button></span>}</>;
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
      {rows?.length === 0 && <p>Aquí aparece lo que registres de este equipo.</p>}
      {rows && rows.length > 0 && (
        <>
          <ul className="cc-history cc-only-phone">
            {rows.map((one) => (
              <li key={one.id}>
                <Thumb icon={icons[one.type]} />
                <span><strong>{said(one)}</strong><span className="cc-note">{[formatDay(one.occurred_on), types[one.type], noteOf(one)].filter(Boolean).join(' · ')}</span><Expense line={one} />{more(one)}</span>
                {spent !== undefined && <strong>{money(one.cost_cents ?? 0)}</strong>}
              </li>
            ))}
          </ul>
          <div className="cc-only-desktop">
            <DataTable
              caption="Historial del equipo" rows={rows} rowKey={({ id }) => id} empty={null}
              columns={[
                { key: 'day', header: 'Fecha', cell: ({ occurred_on }) => formatDay(occurred_on) },
                { key: 'type', header: 'Tipo', cell: (one) => types[one.type] },
                { key: 'what', header: 'Detalle', cell: (one) => <>{said(one)}<span className="cc-note cc-block">{noteOf(one)}</span>{more(one)}</> },
                ...(spent === undefined ? [] : [{ key: 'cost', header: 'Costo', numeric: true, cell: (one: Line) => <Cost line={one} /> }]),
              ]}
            />
          </div>
        </>
      )}
      <LoadMore {...next} />
      {voiding && <VoidUse equipmentId={equipment.id} use={voiding} onClose={() => setVoiding(undefined)} onDone={() => { setVoiding(undefined); reload(); onChange(); }} />}
    </section>
  );
}

/** Who voided it, when and why. */
function Voided({ line: { voided_at, voider, void_reason } }: { line: Line }) {
  const [now] = useState(() => new Date());
  if (!voided_at) return null;
  return <span className="cc-block"><Badge tone="neutral" icon="close">Anulado</Badge><span className="cc-note cc-block">{voider ?? 'Alguien que ya no está'} · {momentName(voided_at, now)} · {void_reason}</span></span>;
}

function Cost({ line }: { line: Line }) {
  return <>{money(line.cost_cents ?? 0)}<Expense line={line} /></>;
}

function Expense({ line: { expense } }: { line: Line }) {
  if (!expense) return null;
  const wait = waits[expense.status];
  return <Link className="cc-block" href={`/finanzas/${expense.id}`}>{expense.folio}{wait && `, ${wait}`}</Link>;
}
