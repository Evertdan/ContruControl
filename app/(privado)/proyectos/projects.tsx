'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useMember } from '@/components/navigation/member';
import { Screen } from '@/components/navigation/screen';
import { TextField } from '@/components/ui/field';
import { Icon } from '@/components/ui/icon';
import { LoadMore } from '@/components/ui/load-more';
import { Progress } from '@/components/ui/progress';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { type Column, DataTable } from '@/components/ui/table';
import { useList, useSettled } from '@/components/use-list';
import { profitLeavesOut } from '@/core/shared/legends';
import { formatMxn } from '@/core/shared/money';
import { permissions } from '@/core/shared/permissions';
import { Filters, noFilter, states } from './filters';
import { type ProjectStatus, StatusBadge } from './project-status';

// eslint-disable-next-line @next/next/no-img-element -- a small drawing that needs no other size
const Drawing = () => <img className="cc-row-drawing" src="/ilustraciones/casa.svg" alt="" loading="lazy" />;

/** A resident does not receive how much was done nor any amount. */
type Listed = { id: string; name: string; client_name: string; location: string; status: ProjectStatus; physical_progress?: string | null; financial_progress?: string; is_out_of_step?: boolean; contract_cents?: number; estimated_profit_cents?: number | null };
type Counts = Record<ProjectStatus, number>;

const money = (cents = 0) => formatMxn(BigInt(cents));
const names: Record<ProjectStatus, [one: string, many: string]> = { active: ['activa', 'activas'], suspended: ['suspendida', 'suspendidas'], completed: ['terminada', 'terminadas'], cancelled: ['cancelada', 'canceladas'] };
const summary = (counts: Counts) => (['active', 'suspended'] as const).filter((state) => state === 'active' || counts[state] > 0).map((state) => `${counts[state]} ${names[state][counts[state] === 1 ? 0 : 1]}`).join(' · ');

export function Projects() {
  const { organization } = useMember();
  const [search, setSearch] = useState('');
  const q = useSettled(search.trim());
  const [filter, setFilter] = useState(noFilter);
  const { status, rows, first, reload, next } = useList<Listed, undefined, { counts: Counts }>('/api/projects', { q, ...filter });
  const canCreate = Boolean(permissions['project.create'][organization.role]);
  const seesMoney = Boolean(permissions['project.read_costs'][organization.role]);
  const amounts: Column<Listed>[] = [
    { key: 'done', header: 'Ejecutado', cell: (one) => <Progress label="Ejecutado" isLabelHidden tone="done" value={one.physical_progress ?? null} /> },
    { key: 'collected', header: 'Cobrado', cell: (one) => <Progress label="Cobrado" isLabelHidden tone="collected" value={one.financial_progress ?? '0'} /> },
    { key: 'contract', header: 'Contrato sin IVA', numeric: true, cell: (one) => money(one.contract_cents) },
    { key: 'profit', header: 'Utilidad est.', numeric: true, cell: (one) => (one.status === 'cancelled' ? 'No aplica' : one.estimated_profit_cents === null ? 'Sin presupuesto' : money(one.estimated_profit_cents)) },
  ];
  const add = canCreate && <Link className="cc-btn cc-btn--primary" href="/proyectos/nuevo"><Icon name="add" />Nueva obra</Link>;
  return (
    <Screen title="Obras" subtitle={first && summary(first.counts)} needs="project.read" action={add}>
      <div className="cc-row cc-row--search">
        <TextField label="Buscar obra o cliente" type="search" value={search} maxLength={100} onChange={(event) => setSearch(event.target.value)} />
        <Filters filter={filter} seesMoney={seesMoney} counts={first?.counts} q={q} onChange={setFilter} />
      </div>
      <div className="cc-pills" role="group" aria-label="Estado">
        {states.slice(0, 4).map(([value, label]) => <button key={value} type="button" className="cc-pill" aria-pressed={value === filter.status} onClick={() => setFilter({ ...filter, status: value })}>{label}</button>)}
      </div>
      {status === undefined && <LoadingList label="Cargando tus obras" />}
      {status !== undefined && !rows && <LoadProblem status={status} title="No pudimos cargar tus obras" onRetry={reload} />}
      {rows?.length === 0 && (q || filter.status || filter.client_id
        ? <Message title="Ninguna obra coincide" detail="Prueba con otra búsqueda o cambia los filtros." />
        : <Message title="Aún no tienes obras" detail={canCreate ? 'Crea la primera o convierte una cotización aceptada.' : 'Aquí aparecen las obras que te asignen.'} action={permissions['quote.read'][organization.role] && <Link className="cc-btn cc-btn--secondary" href="/cotizaciones">Ver cotizaciones</Link>} />)}
      {rows && rows.length > 0 && (
        <>
          <ul className="cc-stack cc-only-phone" aria-label="Obras">
            {rows.map((one) => (
              <li key={one.id} className="cc-card">
                <div className="cc-split"><h2><Link className="cc-card__link" href={`/proyectos/${one.id}`}>{one.name}</Link></h2><StatusBadge status={one.status} isOutOfStep={one.is_out_of_step} /></div>
                <p className="cc-note">{one.client_name} · {one.location}</p>
                {seesMoney && <><Progress label="Ejecutado" tone="done" value={one.physical_progress ?? null} /><Progress label="Cobrado" tone="collected" value={one.financial_progress ?? '0'} /></>}
              </li>
            ))}
          </ul>
          <section className="cc-card cc-only-desktop">
            <DataTable
              caption="Lista" rows={rows} rowKey={(one) => one.id} empty={null}
              columns={[
                { key: 'name', header: 'Obra', cell: (one) => <div className="cc-person"><Drawing /><div><Link href={`/proyectos/${one.id}`}>{one.name}</Link><span className="cc-note cc-block">{one.client_name}</span></div></div> },
                ...(seesMoney ? amounts : [{ key: 'location', header: 'Ubicación', cell: (one: Listed) => one.location }]),
                { key: 'status', header: 'Estado', cell: (one) => <StatusBadge status={one.status} isOutOfStep={one.is_out_of_step} /> },
              ]}
            />
            {seesMoney && rows.some((one) => one.status !== 'cancelled' && typeof one.estimated_profit_cents === 'number') && <p className="cc-note">{profitLeavesOut}</p>}
          </section>
          <LoadMore {...next} />
        </>
      )}
      <div className="cc-only-phone">{add}</div>
    </Screen>
  );
}
