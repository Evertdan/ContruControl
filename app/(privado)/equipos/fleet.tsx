'use client';
import Link from 'next/link';
import { useState } from 'react';
import { momentName } from '@/components/offline/describe';
import { useMember } from '@/components/navigation/member';
import { Screen } from '@/components/navigation/screen';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { TextField } from '@/components/ui/field';
import { Icon } from '@/components/ui/icon';
import { LoadMore } from '@/components/ui/load-more';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { DataTable } from '@/components/ui/table';
import { useList, useSettled } from '@/components/use-list';
import { reveal } from '@/components/ui/reveal';
import { permissions } from '@/core/shared/permissions';
import { Thumb } from '../inventario/photos';
import { type Equipment, meterOf, perHour, placeOf, states, type Status } from './equipment';

const shown: { status: Status | ''; label: string }[] = [{ status: '', label: 'Todos' }, { status: 'active', label: 'Operando' }, { status: 'failure', label: 'Con falla' }, { status: 'maintenance', label: 'En mantenimiento' }, { status: 'inactive', label: 'Inactivos' }, { status: 'in_transit', label: 'En tránsito' }];
const counted = (totals: Record<Status, number>) => shown.filter(({ status }) => status && totals[status] > 0).map(({ status, label }) => `${totals[status as Status]} ${status === 'inactive' && totals[status] === 1 ? 'inactivo' : label.toLowerCase()}`).join(' · ');

const pictureOf = ({ kind }: Equipment) => (kind === 'vehicle' ? 'truck' : 'machine');

/** The machines and vehicles, with what each one shows in its meter. */
export function Fleet() {
  const canAdd = Boolean(permissions['equipment.write'][useMember().organization.role]);
  const [search, setSearch] = useState('');
  const q = useSettled(search.trim());
  const [status, setStatus] = useState<Status | ''>('');
  const [archived, setArchived] = useState(false);
  const { status: answer, rows, totals, reload, next } = useList<Equipment, Record<Status, number>>('/api/equipment', { q, status, ...(archived && { archived: 'true' }) });
  const hasCosts = rows?.some(({ hourly_cost }) => hourly_cost);
  const add = canAdd && <Link className="cc-btn cc-btn--primary" href="/equipos/nuevo"><Icon name="add" />Agregar equipo</Link>;
  return (
    <Screen title="Equipos" subtitle={totals && (counted(totals) || undefined)} needs="equipment.read" action={add}>
      <TextField label="Buscar por nombre" type="search" value={search} maxLength={100} onChange={(event) => setSearch(event.target.value)} />
      <div className="cc-pills cc-pills--scroll" onFocus={reveal} role="group" aria-label="Estado">
        {shown.map((one) => <button key={one.status} type="button" className="cc-pill" aria-pressed={status === one.status} onClick={() => setStatus(one.status)}>{one.label}</button>)}
      </div>
      {answer === undefined && <LoadingList label="Cargando los equipos" />}
      {answer !== undefined && !rows && <LoadProblem status={answer} title="No pudimos cargar los equipos" onRetry={reload} />}
      {rows?.length === 0 && (q || status || archived ? <Message title="Ningún equipo coincide" detail="Prueba con otra búsqueda o cambia los filtros." /> : <Message title="Aún no hay equipos" detail="Agrega tu maquinaria y vehículos para saber cuánto cuestan y cuándo les toca servicio." />)}
      {rows && rows.length > 0 && (
        <>
          <ul className="cc-links cc-only-phone cc-fleet" aria-label="Equipos">
            {rows.map((one) => (
              <li key={one.id}>
                <Link href={`/equipos/${one.id}`}>
                  <Thumb icon={pictureOf(one)} />
                  <span>
                    <strong>{one.name}</strong>
                    <span className="cc-note cc-block">{[placeOf(one), meterOf(one.meter_value, one), one.failures[0]?.description].filter(Boolean).join(' · ')}</span>
                    <Badge {...states[one.status]}>{states[one.status].label}</Badge>
                  </span>
                  {one.hourly_cost && <strong>{perHour(one.hourly_cost.total_cents)}{one.hourly_cost.total_cents !== null && '/h'}</strong>}
                  <Icon name="chevron" />
                </Link>
              </li>
            ))}
          </ul>
          <section className="cc-card cc-only-desktop">
            <DataTable
              caption="Maquinaria y vehículos" rows={rows} rowKey={({ id }) => id} empty={null}
              columns={[
                { key: 'name', header: 'Equipo', cell: (one) => <span className="cc-named"><Thumb icon={pictureOf(one)} /><Link href={`/equipos/${one.id}`}>{one.name}</Link></span> },
                { key: 'place', header: 'Está en', cell: placeOf },
                { key: 'meter', header: 'Contador', numeric: true, cell: (one) => meterOf(one.meter_value, one) },
                { key: 'service', header: 'Próximo servicio', numeric: true, cell: (one) => meterOf(one.next_maintenance_meter, one) },
                ...(hasCosts ? [{ key: 'cost', header: 'Costo/h', numeric: true, cell: ({ hourly_cost }: Equipment) => perHour(hourly_cost?.total_cents) }] : []),
                { key: 'status', header: 'Estado', cell: (one) => <Badge {...states[one.status]}>{states[one.status].label}</Badge> },
              ]}
            />
          </section>
          <div className="cc-only-desktop">
            {rows.map(({ id, name, failures: [failure] }) => failure && (
              <Alert key={id} tone={failure.severity === 'critical' ? 'error' : 'warning'}>
                {name}: {failure.description.replace(/\.$/, '')}. Reportada {momentName(failure.reported_at, new Date())}{failure.reported_by && ` por ${failure.reported_by}`}.
              </Alert>
            ))}
          </div>
          <LoadMore {...next} />
        </>
      )}
      <label className="cc-check"><input type="checkbox" checked={archived} onChange={(event) => setArchived(event.target.checked)} />Ver archivados</label>
      <div className="cc-only-phone">{add}</div>
    </Screen>
  );
}
