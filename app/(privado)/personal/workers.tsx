'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useMember } from '@/components/navigation/member';
import { Screen } from '@/components/navigation/screen';
import { Badge } from '@/components/ui/badge';
import { TextField } from '@/components/ui/field';
import { Icon } from '@/components/ui/icon';
import { LoadMore } from '@/components/ui/load-more';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { DataTable } from '@/components/ui/table';
import { useList, useSettled } from '@/components/use-list';
import { workerStatuses } from '@/core/people/domain/worker';
import { formatMxn } from '@/core/shared/money';
import { permissions } from '@/core/shared/permissions';
import { statusLook, type Worker, type WorkerList, workOf } from './worker';

const initials = (name: string) => name.split(/\s+/).slice(0, 2).map((word) => word[0]).join('').toUpperCase();
const states = [['active', 'Activos'], ['inactive', 'Inactivos']] as const;
const kinds = [['', 'Todos'], ['site', 'De obra'], ['office', 'De oficina']] as const;
const StatusBadge = ({ status }: Pick<Worker, 'status'>) => <Badge {...statusLook[status]}>{workerStatuses[status]}</Badge>;

export function Workers() {
  const { role } = useMember().organization;
  const [search, setSearch] = useState('');
  const q = useSettled(search.trim());
  const [state, setState] = useState('active');
  const [kind, setKind] = useState('');
  const { status, rows, first, reload, next } = useList<Worker, undefined, WorkerList>('/api/employees', { q, state, kind });
  const active = first?.counts.active;
  const canWrite = Boolean(permissions['worker.write'][role]);
  const seesWage = Boolean(permissions['worker.read_wage'][role]);
  const add = canWrite && <Link className="cc-btn cc-btn--secondary" href="/personal/nuevo"><Icon name="add" />Agregar trabajador</Link>;
  const shortcuts = (
    <>
      {permissions['attendance.write'][role] && <Link className="cc-btn cc-btn--primary" href="/personal/lista"><Icon name="check" />Pasar lista</Link>}
      <Link className="cc-btn cc-btn--secondary" href="/personal/asistencia">Asistencia</Link>
      {permissions['payroll.read'][role] && <Link className="cc-btn cc-btn--secondary" href="/personal/nomina">Prenómina</Link>}
    </>
  );
  return (
    <Screen title="Personal" subtitle={active === undefined ? undefined : active === 1 ? '1 persona activa' : `${active} personas activas`} needs="worker.read" action={<>{shortcuts}{add}</>}>
      <div className="cc-only-phone"><div className="cc-row">{shortcuts}</div></div>
      <TextField label="Buscar por nombre o puesto" type="search" value={search} maxLength={100} onChange={(event) => setSearch(event.target.value)} />
      <div className="cc-tabs" role="group" aria-label="Estado">
        {states.map(([value, label]) => <button key={value} type="button" className="cc-pill" aria-pressed={value === state} onClick={() => setState(value)}>{label}</button>)}
      </div>
      <div className="cc-tabs" role="group" aria-label="Tipo de personal">
        {kinds.map(([value, label]) => <button key={value} type="button" className="cc-pill" aria-pressed={value === kind} onClick={() => setKind(value)}>{label}</button>)}
      </div>
      {status === undefined && <LoadingList label="Cargando a tu personal" />}
      {status !== undefined && !rows && <LoadProblem status={status} title="No pudimos cargar a tu personal" onRetry={reload} />}
      {rows?.length === 0 && (q || kind ? <Message title="Nadie coincide" detail="Prueba con otra búsqueda o cambia los filtros." />
        : state === 'inactive' ? <Message title="No hay bajas" detail="Aquí verás a quien dejó la empresa, con su historial." />
          : <Message title="Aún no tienes personal" detail={canWrite ? 'Agrega a tu primer trabajador para pasar lista y calcular su pago.' : 'Cuando alguien trabaje en tus obras, aparecerá aquí.'} />)}
      {rows && rows.length > 0 && (
        <>
          <div className="cc-only-phone">
            <ul className="cc-links" aria-label="Personal">
              {rows.map((one) => (
                <li key={one.id}>
                  <Link href={`/personal/${one.id}`}>
                    <span className="cc-avatar" aria-hidden="true">{initials(one.name)}</span>
                    <span><strong>{one.name}</strong><span className="cc-note cc-block">{workOf(one)}</span>{one.status !== 'active' && <StatusBadge status={one.status} />}</span>
                    <Icon name="chevron" />
                  </Link>
                </li>
              ))}
            </ul>
          </div>
          <div className="cc-only-desktop">
            <section className="cc-card">
              <DataTable
                caption="Plantilla" rows={rows} rowKey={(one) => one.id} empty={null}
                columns={[
                  { key: 'name', header: 'Nombre', cell: (one) => <Link href={`/personal/${one.id}`}>{one.name}</Link> },
                  { key: 'category', header: 'Puesto', cell: (one) => one.category },
                  { key: 'projects', header: 'Obra', cell: (one) => one.projects.map(({ name }) => name).join(', ') || 'Sin obra' },
                  ...(seesWage ? [{ key: 'wage', header: 'Sueldo por día', numeric: true, cell: (one: Worker) => formatMxn(BigInt(one.daily_wage_cents ?? 0)) }] : []),
                  { key: 'status', header: 'Estado', cell: (one) => <StatusBadge status={one.status} /> },
                ]}
              />
            </section>
          </div>
          <LoadMore {...next} />
        </>
      )}
      <div className="cc-only-phone">{add}</div>
    </Screen>
  );
}
