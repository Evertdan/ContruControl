'use client';
import { type FormEvent, useState } from 'react';
import { Button } from '@/components/ui/button';
import { SelectField } from '@/components/ui/field';
import { Sheet } from '@/components/ui/sheet';

/** An empty value is what the list does on its own. */
export const noFilter = { balance: '', category: '', archived: '', order: '' };
export type Filter = typeof noFilter;

type Props = { filter: Filter; categories: string[]; /** Who does not see costs cannot filter by them. */ seesMoney: boolean; onChange: (filter: Filter) => void };
export function Filters({ filter, categories, seesMoney, onChange }: Props) {
  const [isOpen, setIsOpen] = useState(false);
  const count = [filter.balance, filter.category, filter.archived].filter(Boolean).length;
  const apply = (one: Filter) => { onChange(one); setIsOpen(false); };
  const choice = (name: 'balance' | 'archived', title: string, options: [string, string][]) => (
    <fieldset className="cc-choices">
      <legend>{title}</legend>
      <div className="cc-options">{options.map(([value, label]) => <label key={value} className="cc-choice"><input type="radio" name={name} value={value} defaultChecked={filter[name] === value} />{label}</label>)}</div>
    </fieldset>
  );
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    apply({ ...noFilter, ...Object.fromEntries(new FormData(event.currentTarget)) });
  }
  return (
    <>
      <Button variant="secondary" onClick={() => setIsOpen(true)}>{count > 0 ? `Filtrar (${count})` : 'Filtrar'}</Button>
      {isOpen && (
        <Sheet open title="Filtrar proveedores" onClose={() => setIsOpen(false)}>
          <form className="cc-form" onSubmit={submit}>
            {seesMoney && choice('balance', 'Saldo', [['', 'Todos'], ['owed', 'Les debo']])}
            <SelectField label="Qué venden" name="category" defaultValue={filter.category}>
              <option value="">Todo</option>
              {categories.map((one) => <option key={one} value={one}>{one}</option>)}
            </SelectField>
            {choice('archived', 'Proveedores', [['', 'En uso'], ['true', 'Archivados']])}
            {seesMoney && <SelectField label="Ordenar por" name="order" defaultValue={filter.order}><option value="">Nombre</option><option value="balance">Saldo, de mayor a menor</option></SelectField>}
            <div className="cc-row">
              <Button variant="secondary" onClick={() => apply(noFilter)}>Limpiar</Button>
              <Button type="submit">Aplicar</Button>
            </div>
          </form>
        </Sheet>
      )}
    </>
  );
}
