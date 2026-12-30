'use client';
import Link from 'next/link';
import { useState } from 'react';
import { Screen } from '@/components/navigation/screen';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { SelectField, TextField } from '@/components/ui/field';
import { Icon } from '@/components/ui/icon';
import { LoadMore } from '@/components/ui/load-more';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { DataTable } from '@/components/ui/table';
import { useList, useSettled } from '@/components/use-list';
import { money } from '../finanzas/movement-status';
import { MoveLinks } from './move-links';
import { usePlaces } from './places';
import { Sections } from './sections';
import { levels, type PlaceLevel, statusOf, type Stock } from './stock';

type Totals = { places: { location_id: string; value_cents?: number }[] };
const minimumOf = ({ minimum_quantity }: PlaceLevel) => (minimum_quantity === null ? undefined : `mínimo ${minimum_quantity}`);

/** What there is of each material, in one place or in all of them. */
export function Inventory() {
  const [search, setSearch] = useState('');
  const q = useSettled(search.trim());
  const [place, setPlace] = useState('');
  const [low, setLow] = useState(false);
  const places = usePlaces();
  const { status, rows, first, reload, next } = useList<Stock, undefined, Totals>('/api/inventory/stock', { q, location_id: place, low: low ? 'true' : '' });
  const counted = first?.places.filter(({ location_id }) => !place || location_id === place) ?? [];
  const value = counted.length > 0 && counted.every(({ value_cents }) => value_cents !== undefined) ? counted.reduce((sum, { value_cents = 0 }) => sum + value_cents, 0) : undefined;
  // Only against a minimum: a negative one without it has its own badge.
  const short = rows?.filter((one) => one.places.some((at) => at.minimum_quantity !== null && at.status !== 'enough')) ?? [];
  // With more pages or a search, what is here is not all of them.
  const isPartial = next.isLeft || Boolean(q);
  return (
    <Screen title="Inventario" subtitle={place ? places.find(({ id }) => id === place)?.name : 'Todas las ubicaciones'} needs="inventory.read" action={rows && <MoveLinks part="title" />}>
      <Sections />
      {!low && short.length > 0 && <Alert tone="warning">{short.length === 1 ? `${short[0]!.name} está en el mínimo o por debajo.` : `${isPartial ? 'Al menos ' : ''}${short.length} materiales están en el mínimo o por debajo.`}</Alert>}
      <TextField label="Buscar material" type="search" value={search} maxLength={100} onChange={(event) => setSearch(event.target.value)} />
      <SelectField label="Ubicación" value={place} onChange={(event) => setPlace(event.target.value)}>
        <option value="">Todas</option>
        {places.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
      </SelectField>
      <div className="cc-pills" role="group" aria-label="Existencia">
        <button type="button" className="cc-pill" aria-pressed={!low} onClick={() => setLow(false)}>Todos</button>
        <button type="button" className="cc-pill" aria-pressed={low} onClick={() => setLow(true)}>Por acabarse</button>
      </div>
      {rows && <div className="cc-only-phone"><MoveLinks /></div>}
      {rows && <div className="cc-only-desktop"><MoveLinks part="use" /></div>}
      {value !== undefined && !q && !low && <p>Valor al último costo: <strong>{money(value)}</strong></p>}
      {status === undefined && <LoadingList label="Cargando el inventario" />}
      {status !== undefined && !rows && <LoadProblem status={status} title="No pudimos cargar el inventario" onRetry={reload} />}
      {rows?.length === 0 && (q || place || low ? <Message title="Ningún material coincide" detail="Prueba con otra búsqueda o elige otra ubicación." /> : <Message title="Aún no hay materiales" detail="Agrega el primero, o recibe un pedido: su material aparece aquí." />)}
      {rows && rows.length > 0 && (
        <>
          <ul className="cc-links cc-only-phone" aria-label="Materiales">
            {rows.map((one) => {
              const state = levels[statusOf(one.places)];
              const minimum = place && one.places[0] && minimumOf(one.places[0]);
              return (
                <li key={one.id}>
                  <Link href={`/inventario/${one.id}`}>
                    <span><strong>{one.name}</strong>{minimum && <span className="cc-note cc-block">{minimum}</span>}{state !== levels.enough && <Badge {...state}>{state.label}</Badge>}</span>
                    <strong>{one.quantity} {one.unit}</strong>
                    <Icon name="chevron" />
                  </Link>
                </li>
              );
            })}
          </ul>
          <section className="cc-card cc-only-desktop">
            <DataTable
              caption="Materiales" rows={rows} rowKey={({ id }) => id} empty={null}
              columns={[
                { key: 'name', header: 'Material', cell: (one) => <><Link href={`/inventario/${one.id}`}>{one.name}</Link>{one.category && <span className="cc-note cc-block">{one.category}</span>}</> },
                { key: 'places', header: 'Dónde hay', cell: (one) => one.places.map((at) => <span key={at.location_id} className="cc-block">{at.name}: {at.quantity} {one.unit}{minimumOf(at) && `, ${minimumOf(at)}`}</span>) },
                { key: 'quantity', header: 'Hay', numeric: true, cell: (one) => `${one.quantity} ${one.unit}` },
                { key: 'status', header: 'Estado', cell: (one) => { const state = levels[statusOf(one.places)]; return <Badge {...state}>{state.label}</Badge>; } },
              ]}
            />
          </section>
          <LoadMore {...next} />
        </>
      )}
    </Screen>
  );
}
