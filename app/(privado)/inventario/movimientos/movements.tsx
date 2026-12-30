'use client';
import { type FormEvent, useState } from 'react';
import { Screen } from '@/components/navigation/screen';
import { Button } from '@/components/ui/button';
import { SelectField, TextField } from '@/components/ui/field';
import { LoadMore } from '@/components/ui/load-more';
import { Sheet } from '@/components/ui/sheet';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { useAskedId } from '@/components/use-asked-id';
import { useList } from '@/components/use-list';
import { useLoad } from '@/components/use-load';
import { MovementRows } from '../movement-rows';
import { usePlaces } from '../places';
import { Sections } from '../sections';
import type { Movement, Place, Stock } from '../stock';

type Filter = { view: string; material_id: string; location_id: string; from: string; to: string };
const none: Filter = { view: '', material_id: '', location_id: '', from: '', to: '' };
const views = [['', 'Todos'], ['in', 'Entradas'], ['out', 'Salidas'], ['transfer', 'Traslados']] as const;

/** Everything that moved. From a material, only its own. */
export function Movements() {
  const material = useAskedId('material');
  return material === undefined ? null : <List key={material} material={material} />;
}

function List({ material }: { material: string }) {
  const [filter, setFilter] = useState<Filter>({ ...none, material_id: material });
  const [isChoosing, setIsChoosing] = useState(false);
  const places = usePlaces();
  const { status, rows, reload, next } = useList<Movement>('/api/inventory/movements', filter);
  const count = Object.values(filter).filter(Boolean).length;
  return (
    <Screen title="Inventario" subtitle={places.find(({ id }) => id === filter.location_id)?.name ?? 'Todas las ubicaciones'} back={material ? `/inventario/${material}` : undefined} needs="inventory.read">
      <Sections />
      <div className="cc-row"><Button variant="secondary" onClick={() => setIsChoosing(true)}>{count > 0 ? `Filtrar (${count})` : 'Filtrar'}</Button></div>
      {status === undefined && <LoadingList label="Cargando los movimientos" />}
      {status !== undefined && !rows && <LoadProblem status={status} title="No pudimos cargar los movimientos" onRetry={reload} />}
      {rows?.length === 0 && (count > 0 ? <Message title="Ningún movimiento coincide" detail="Cambia los filtros para ver otros." /> : <Message title="Aún no hay movimientos" detail="Las entregas, los usos y los traslados aparecen aquí." />)}
      {rows && rows.length > 0 && <section className="cc-card"><MovementRows rows={rows} label="Movimientos" /></section>}
      <LoadMore {...next} />
      {isChoosing && <Filters filter={filter} places={places} onClose={() => setIsChoosing(false)} onChange={(chosen) => { setFilter(chosen); setIsChoosing(false); }} />}
    </Screen>
  );
}

function Filters({ filter, places, onChange, onClose }: { filter: Filter; places: Place[]; onChange: (filter: Filter) => void; onClose: () => void }) {
  const materials = useLoad<{ data: Stock[] }>('/api/inventory/stock?limit=100').data?.data;
  const [error, setError] = useState<string>();
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const chosen = Object.fromEntries(new FormData(event.currentTarget)) as Filter;
    if (chosen.from && chosen.to && chosen.from > chosen.to) return setError('La fecha final debe ser igual o posterior a la inicial.');
    onChange(chosen);
  }
  return (
    <Sheet open title="Filtrar movimientos" onClose={onClose}>
      <form className="cc-form" onSubmit={submit} noValidate>
        <fieldset className="cc-choices">
          <legend>Tipo</legend>
          <div className="cc-options">{views.map(([value, label]) => <label key={value} className="cc-choice"><input type="radio" name="view" value={value} defaultChecked={filter.view === value} />{label}</label>)}</div>
        </fieldset>
        {/* Its choice comes with the list: before that, the one already chosen would be lost. */}
        <SelectField key={materials ? 'ready' : 'waiting'} label="Material" name="material_id" defaultValue={filter.material_id}>
          <option value="">Todos</option>
          {filter.material_id && !materials?.some(({ id }) => id === filter.material_id) && <option value={filter.material_id}>El que elegiste</option>}
          {materials?.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
        </SelectField>
        <SelectField label="Ubicación" name="location_id" defaultValue={filter.location_id}>
          <option value="">Todas</option>
          {places.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
        </SelectField>
        <div className="cc-pair">
          <TextField label="Desde" type="date" name="from" defaultValue={filter.from} />
          <TextField label="Hasta" type="date" name="to" defaultValue={filter.to} error={error} />
        </div>
        <div className="cc-row">
          <Button variant="secondary" onClick={() => onChange(none)}>Limpiar</Button>
          <Button type="submit">Aplicar</Button>
        </div>
      </form>
    </Sheet>
  );
}
