'use client';
import { type FormEvent, useState } from 'react';
import { Button } from '@/components/ui/button';
import { SelectField } from '@/components/ui/field';
import { Sheet } from '@/components/ui/sheet';

/** An empty value is what the list does on its own. */
export const noFilter = { balance: '', projects: '', archived: '', order: '' };
export type Filter = typeof noFilter;

const groups = [
  { name: 'balance', title: 'Saldo', options: [['', 'Todos'], ['owed', 'Con saldo'], ['overdue', 'Vencido']] },
  { name: 'projects', title: 'Obras', options: [['', 'Todas'], ['active', 'Activas'], ['none', 'Sin obra activa']] },
  { name: 'archived', title: 'Clientes', options: [['', 'En uso'], ['true', 'Archivados']] },
] as const;

export function Filters({ filter, onChange }: { filter: Filter; onChange: (filter: Filter) => void }) {
  const [isOpen, setIsOpen] = useState(false);
  const count = groups.filter(({ name }) => filter[name]).length;
  const apply = (one: Filter) => { onChange(one); setIsOpen(false); };
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    apply({ ...noFilter, ...Object.fromEntries(new FormData(event.currentTarget)) });
  }
  return (
    <>
      <Button variant="secondary" onClick={() => setIsOpen(true)}>{count > 0 ? `Filtrar (${count})` : 'Filtrar'}</Button>
      {isOpen && (
        <Sheet open title="Filtrar clientes" onClose={() => setIsOpen(false)}>
          <form className="cc-form" onSubmit={submit}>
            {groups.map(({ name, title, options }) => (
              <fieldset key={name} className="cc-choices">
                <legend>{title}</legend>
                <div className="cc-options">
                  {options.map(([value, label]) => (
                    <label key={value} className="cc-choice"><input type="radio" name={name} value={value} defaultChecked={filter[name] === value} />{label}</label>
                  ))}
                </div>
              </fieldset>
            ))}
            <SelectField label="Ordenar por" name="order" defaultValue={filter.order}>
              <option value="">Nombre</option><option value="balance">Lo que deben, de mayor a menor</option><option value="recent">Más recientes</option>
            </SelectField>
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
