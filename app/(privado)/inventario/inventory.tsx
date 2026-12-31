'use client';
import Link from 'next/link';
import { useState, useSyncExternalStore } from 'react';
import { Screen } from '@/components/navigation/screen';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { TextField } from '@/components/ui/field';
import { Icon } from '@/components/ui/icon';
import { LoadMore } from '@/components/ui/load-more';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { DataTable } from '@/components/ui/table';
import { useList, useSettled } from '@/components/use-list';
import { measure } from '@/core/shared/measure';
import { money } from '../finanzas/movement-status';
import { stateOf, type Tool, whereIs } from './herramienta/tool';
import { MoveLinks } from './move-links';
import { Thumb } from './photos';
import { PlacePicker } from './place-picker';
import { usePlaces } from './places';
import { Sections } from './sections';
import { levels, type PlaceLevel, statusOf, type Stock } from './stock';

type Totals = { places: { location_id: string; value_cents?: number }[] };
const minimumsOf = (places: PlaceLevel[]) => places.filter(({ minimum_quantity }) => minimum_quantity !== null);
const wide = () => matchMedia('(min-width: 1024px)');
const onResize = (changed: () => void) => {
  const query = wide();
  query.addEventListener('change', changed);
  return () => query.removeEventListener('change', changed);
};

/** The pieces of the same place and search, under the materials of a desktop. */
function OwnedTools({ q, place }: { q: string; place: string }) {
  const { status, rows, reload, next } = useList<Tool>('/api/assets', { q, location_id: place });
  if (status === undefined) return <LoadingList label="Cargando la herramienta" />;
  if (!rows) return <LoadProblem status={status} title="No pudimos cargar la herramienta" onRetry={reload} />;
  if (rows.length === 0) return null;
  const hasValue = rows.some(({ value_cents }) => value_cents !== undefined);
  // A search or a page left out is not all of it: no total then.
  const total = hasValue && !q && !next.isLeft ? money(rows.reduce((sum, { value_cents = 0 }) => sum + value_cents, 0)) : undefined;
  return (
    <>
      <section className="cc-card cc-stock">
        <DataTable
          caption="Herramienta" rows={rows} rowKey={({ id }) => id} empty={null}
          columns={[
            { key: 'name', header: 'Herramienta', total: total && 'Total', cell: (one) => <span className="cc-named"><Thumb photo={one.photo_id} icon="box" /><Link href={`/inventario/herramienta/${one.id}`}>{one.name}</Link></span> },
            { key: 'where', header: 'Está en', cell: whereIs },
            { key: 'who', header: 'Responsable', cell: ({ responsible }) => responsible ?? 'Sin asignar' },
            ...(hasValue ? [{ key: 'value', header: 'Valor', numeric: true, total, cell: ({ value_cents = 0 }: Tool) => money(value_cents) }] : []),
            { key: 'status', header: 'Estado', cell: (one) => <Badge {...stateOf(one)}>{stateOf(one).label}</Badge> },
          ]}
        />
      </section>
      <LoadMore {...next} />
    </>
  );
}

/** What there is of each material, in one place or in all of them. */
export function Inventory() {
  const [search, setSearch] = useState('');
  const q = useSettled(search.trim());
  const [place, setPlace] = useState('');
  const [low, setLow] = useState(false);
  const places = usePlaces();
  const isWide = useSyncExternalStore(onResize, () => wide().matches, () => false);
  const { status, rows, first, reload, next } = useList<Stock, undefined, Totals>('/api/inventory/stock', { q, location_id: place, low: low ? 'true' : '' });
  const counted = first?.places.filter(({ location_id }) => !place || location_id === place) ?? [];
  const value = counted.length > 0 && counted.every(({ value_cents }) => value_cents !== undefined) ? counted.reduce((sum, { value_cents = 0 }) => sum + value_cents, 0) : undefined;
  // Only against a minimum: a negative one without it has its own badge.
  const short = rows?.filter((one) => one.places.some((at) => at.minimum_quantity !== null && at.status !== 'enough')) ?? [];
  // With more pages or a search, what is here is not all of them.
  const isPartial = next.isLeft || Boolean(q);
  // A column for each place while they fit; with more, one column says where.
  const spread = [...new Map(rows?.flatMap((one) => one.places.map((at) => [at.location_id, at] as const))).values()]
    .sort((a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name, 'es-MX'));
  const isByPlace = spread.length > 0 && spread.length <= 3;
  const minimums = rows?.flatMap((one) => minimumsOf(one.places)) ?? [];
  const isOnSite = minimums.every(({ kind }) => kind === 'project');
  // The number alone only when nobody can wonder which place it is of.
  const isPlain = Boolean(place) || (isOnSite && spread.filter(({ kind }) => kind === 'project').length === 1);
  const minimumText = ({ minimum_quantity, name }: PlaceLevel) => (isPlain ? minimum_quantity : `${minimum_quantity} en ${name}`);
  const find = isWide ? 'Buscar material o herramienta' : 'Buscar material';
  return (
    <Screen title="Inventario" subtitle={place ? places.find(({ id }) => id === place)?.name : 'Todas las ubicaciones'} needs="inventory.read" action={rows && <MoveLinks part="title" />}>
      <Sections />
      <div className="cc-find">
        <TextField label={find} placeholder={find} type="search" value={search} maxLength={100} onChange={(event) => setSearch(event.target.value)} />
        <PlacePicker places={places} value={place} isWide={isWide} onChange={setPlace} />
      </div>
      {!low && short.length > 0 && <Alert tone="warning">{short.length === 1 ? `${short[0]!.name} está en el mínimo o por debajo.` : `${isPartial ? 'Al menos ' : ''}${short.length} materiales están en el mínimo o por debajo.`}</Alert>}
      <div className="cc-pills" role="group" aria-label="Existencia">
        <button type="button" className="cc-pill" aria-pressed={!low} onClick={() => setLow(false)}>Todos</button>
        <button type="button" className="cc-pill" aria-pressed={low} onClick={() => setLow(true)}>Por acabarse</button>
      </div>
      {value !== undefined && !q && !low && <p>Valor al último costo: <strong>{money(value)}</strong></p>}
      {status === undefined && <LoadingList label="Cargando el inventario" />}
      {status !== undefined && !rows && <LoadProblem status={status} title="No pudimos cargar el inventario" onRetry={reload} />}
      {rows?.length === 0 && (q || place || low ? <Message title="Ningún material coincide" detail="Prueba con otra búsqueda o elige otra ubicación." /> : <Message title="Aún no hay materiales" detail="Agrega el primero, o recibe un pedido: su material aparece aquí." />)}
      {rows && rows.length > 0 && (
        <>
          <ul className="cc-links cc-only-phone cc-stock__list" aria-label="Materiales">
            {rows.map((one) => {
              const state = levels[statusOf(one.places)];
              return (
                <li key={one.id}>
                  <Link href={`/inventario/${one.id}`}>
                    <Icon name="box" />
                    <span>
                      <strong>{one.name}</strong>
                      {minimumsOf(one.places).map((at) => <span key={at.location_id} className="cc-note">Mínimo {place ? at.minimum_quantity : `${at.minimum_quantity} en ${at.name}`}</span>)}
                      {state !== levels.enough && <Badge {...state}>{state.label}</Badge>}
                    </span>
                    <strong>{measure(one.quantity, one.unit)}</strong>
                    <Icon name="chevron" />
                  </Link>
                </li>
              );
            })}
          </ul>
          <section className="cc-card cc-only-desktop cc-stock">
            <DataTable
              caption="Materiales" rows={rows} rowKey={({ id }) => id} empty={null}
              columns={[
                { key: 'name', header: 'Material', cell: (one) => <span className="cc-named"><Thumb icon="box" /><span><Link href={`/inventario/${one.id}`}>{one.name}</Link>{one.category && <span className="cc-note cc-block">{one.category}</span>}</span></span> },
                ...(isByPlace
                  ? spread.map(({ location_id, name }) => ({ key: location_id, header: name, numeric: true, cell: (one: Stock) => measure(one.places.find((at) => at.location_id === location_id)?.quantity ?? '0', one.unit) }))
                  : [
                      { key: 'places', header: 'Dónde hay', cell: (one: Stock) => one.places.map((at) => <span key={at.location_id} className="cc-block">{at.name}: {measure(at.quantity, one.unit)}</span>) },
                      { key: 'quantity', header: 'Hay', numeric: true, cell: (one: Stock) => measure(one.quantity, one.unit) },
                    ]),
                ...(minimums.length > 0 ? [{ key: 'minimum', header: isOnSite ? 'Mínimo en obra' : 'Mínimo', numeric: true, cell: (one: Stock) => (minimumsOf(one.places).length === 0 ? 'Sin mínimo' : minimumsOf(one.places).map((at) => <span key={at.location_id} className="cc-block">{minimumText(at)}</span>)) }] : []),
                { key: 'status', header: 'Estado', cell: (one) => { const state = levels[statusOf(one.places)]; return <Badge {...state}>{state.label}</Badge>; } },
              ]}
            />
          </section>
          <LoadMore {...next} />
        </>
      )}
      {isWide && !low && <OwnedTools q={q} place={place} />}
      {rows && <div className="cc-only-phone"><MoveLinks /></div>}
      <div className="cc-only-desktop">
        <div className="cc-row">
          {rows && <MoveLinks part="use" />}
          <Link className="cc-btn cc-btn--secondary" href="/inventario/movimientos">Ver movimientos</Link>
        </div>
      </div>
    </Screen>
  );
}
