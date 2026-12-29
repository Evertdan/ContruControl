'use client';
import { type FormEvent, useState } from 'react';
import { Button } from '@/components/ui/button';
import { SelectField } from '@/components/ui/field';
import { Sheet } from '@/components/ui/sheet';
import { useList } from '@/components/use-list';

export const states = [['', 'Todas'], ['active', 'Activas'], ['suspended', 'Suspendidas'], ['completed', 'Terminadas'], ['cancelled', 'Canceladas']] as const;
/** An empty value is what the list does on its own. */
export const noFilter = { status: '', client_id: '', order: '' };
export type Filter = typeof noFilter;
type Props = { filter: Filter; seesMoney: boolean; onChange: (filter: Filter) => void };

export function Filters(props: Props) {
  const [isOpen, setIsOpen] = useState(false);
  const count = Object.values(props.filter).filter(Boolean).length;
  return (
    <>
      <Button variant="secondary" onClick={() => setIsOpen(true)}>{count > 0 ? `Filtrar (${count})` : 'Filtrar'}</Button>
      {isOpen && <FilterSheet {...props} onClose={() => setIsOpen(false)} />}
    </>
  );
}

function FilterSheet({ filter, seesMoney, onChange, onClose }: Props & { onClose: () => void }) {
  const clients = useList<{ id: string; name: string }>('/api/clients', { limit: '100' });
  const apply = (one: Filter) => { onChange(one); onClose(); };
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    apply({ ...filter, ...Object.fromEntries(new FormData(event.currentTarget)) });
  }
  return (
    <Sheet open title="Filtrar obras" onClose={onClose}>
      <form className="cc-form" onSubmit={submit}>
        <fieldset className="cc-choices">
          <legend>Estado</legend>
          <div className="cc-options">
            {states.map(([value, label]) => <label key={value} className="cc-choice"><input type="radio" name="status" value={value} defaultChecked={filter.status === value} />{label}</label>)}
          </div>
        </fieldset>
        {clients.rows && (
          <SelectField label="Cliente" name="client_id" defaultValue={filter.client_id} hint={clients.next.isLeft ? 'Aparecen los primeros 100. Los demás se encuentran con el buscador.' : undefined}>
            <option value="">Todos</option>
            {clients.rows.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
          </SelectField>
        )}
        {seesMoney && (
          <SelectField label="Ordenar por" name="order" defaultValue={filter.order}>
            <option value="">Más recientes</option><option value="progress">Avance</option><option value="value">Valor del contrato</option>
          </SelectField>
        )}
        <div className="cc-row">
          <Button variant="secondary" onClick={() => apply(noFilter)}>Limpiar filtros</Button>
          <Button type="submit">Ver obras</Button>
        </div>
      </form>
    </Sheet>
  );
}
