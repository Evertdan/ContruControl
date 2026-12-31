'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useMember } from '@/components/navigation/member';
import { Screen } from '@/components/navigation/screen';
import { Badge } from '@/components/ui/badge';
import { SelectField, TextField } from '@/components/ui/field';
import { Icon } from '@/components/ui/icon';
import { LoadMore } from '@/components/ui/load-more';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { DataTable } from '@/components/ui/table';
import { useList, useSettled } from '@/components/use-list';
import { permissions } from '@/core/shared/permissions';
import { money } from '../../finanzas/movement-status';
import { Thumb } from '../photos';
import { usePlaces } from '../places';
import { Sections } from '../sections';
import { late, stateOf, states, type Tool, whereIs } from './tool';

/** Each piece, where it is and who has it. */
export function Tools() {
  const canAdd = Boolean(permissions['inventory.adjust'][useMember().organization.role]);
  const [search, setSearch] = useState('');
  const q = useSettled(search.trim());
  const [place, setPlace] = useState('');
  const [status, setStatus] = useState('');
  const places = usePlaces();
  const { status: answer, rows, reload, next } = useList<Tool>('/api/assets', { q, location_id: place, ...(status === 'late' ? { late: 'true' } : { status }) });
  const hasValue = rows?.some(({ value_cents }) => value_cents !== undefined);
  const add = (variant: 'primary' | 'secondary') => canAdd && <Link className={`cc-btn cc-btn--${variant}`} href="/inventario/herramienta/nueva"><Icon name="add" />Agregar herramienta</Link>;
  return (
    <Screen title="Inventario" subtitle={places.find(({ id }) => id === place)?.name ?? 'Todas las ubicaciones'} needs="inventory.read" action={add('primary')}>
      <Sections />
      <div className="cc-search">
        <Icon name="search" />
        <TextField label="Buscar por nombre, clave o serie" placeholder="Buscar herramienta" type="search" value={search} maxLength={100} onChange={(event) => setSearch(event.target.value)} />
      </div>
      <div className="cc-pair cc-pair--short cc-tool-filters">
        <SelectField label="Ubicación" value={place} onChange={(event) => setPlace(event.target.value)}>
          <option value="">Todas</option>
          {places.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
        </SelectField>
        <SelectField label="Estado" value={status} onChange={(event) => setStatus(event.target.value)}>
          <option value="">Toda la que tienes</option>
          {Object.entries(states).map(([value, { label }]) => <option key={value} value={value}>{label}</option>)}
          <option value="late">{late.label}</option>
        </SelectField>
      </div>
      {answer === undefined && <LoadingList label="Cargando la herramienta" />}
      {answer !== undefined && !rows && <LoadProblem status={answer} title="No pudimos cargar la herramienta" onRetry={reload} />}
      {rows?.length === 0 && (q || place || status ? <Message title="Ninguna herramienta coincide" detail="Prueba con otra búsqueda o cambia los filtros." /> : <Message title="Aún no hay herramienta" detail="Agrega cada pieza para saber dónde está y quién la tiene." />)}
      {rows && rows.length > 0 && (
        <>
          <ul className="cc-links cc-tool-list cc-only-phone" aria-label="Herramienta">
            {rows.map((one) => (
              <li key={one.id}>
                <Link href={`/inventario/herramienta/${one.id}`}>
                  <Thumb photo={one.photo_id} icon="box" />
                  <span><strong>{one.name}</strong><span className="cc-note cc-block">{[whereIs(one), one.responsible].filter(Boolean).join(' · ')}</span><Badge {...stateOf(one)}>{stateOf(one).label}</Badge></span>
                  <Icon name="chevron" />
                </Link>
              </li>
            ))}
          </ul>
          <section className="cc-card cc-only-desktop">
            <DataTable
              caption="Herramienta" rows={rows} rowKey={({ id }) => id} empty={null}
              columns={[
                { key: 'name', header: 'Herramienta', cell: (one) => <span className="cc-named"><Thumb photo={one.photo_id} icon="box" /><span><Link href={`/inventario/herramienta/${one.id}`}>{one.name}</Link><span className="cc-note cc-block">{one.code}</span></span></span> },
                { key: 'where', header: 'Está en', cell: whereIs },
                { key: 'who', header: 'Responsable', cell: ({ responsible }) => responsible ?? 'Sin asignar' },
                ...(hasValue ? [{ key: 'value', header: 'Valor', numeric: true, cell: ({ value_cents }: Tool) => money(value_cents ?? 0) }] : []),
                { key: 'status', header: 'Estado', cell: (one) => <Badge {...stateOf(one)}>{stateOf(one).label}</Badge> },
              ]}
            />
          </section>
          <LoadMore {...next} />
        </>
      )}
      <div className="cc-only-phone">{add('secondary')}</div>
    </Screen>
  );
}
