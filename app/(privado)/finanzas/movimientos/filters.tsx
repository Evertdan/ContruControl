'use client';
import { type FormEvent, useState } from 'react';
import { useRecords } from '@/components/offline/sync';
import { Button } from '@/components/ui/button';
import { SelectField, TextField } from '@/components/ui/field';
import { Sheet } from '@/components/ui/sheet';
import { useList } from '@/components/use-list';
import { expenseCategories, incomeCategories } from '@/core/finance/domain/expense';
import { centsOf, formatMxn } from '@/core/shared/money';
import { type Filter, noFilter } from './empty-filter';

type Props = { filter: Filter; seesIncome: boolean; onChange: (filter: Filter) => void };

const types = [['', 'Todos'], ['income', 'Cobros'], ['expense', 'Gastos']] as const;
const states = [['', 'Todos'], ['pending', 'Por autorizar'], ['approved', 'Aprobado'], ['rejected', 'Rechazado'], ['cancelled', 'Cancelado']] as const;
const amount = (cents: string) => (cents ? formatMxn(BigInt(cents)).slice(1) : '');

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

function FilterSheet({ filter, seesIncome, onChange, onClose }: Props & { onClose: () => void }) {
  const projects = useList<{ id: string; name: string }>('/api/projects', { limit: '100' });
  const budgets = useRecords<{ id: string; categories: { id: string; name: string }[] }>('budget');
  const [project, setProject] = useState(filter.project_id);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const lines = budgets?.find(({ id }) => id === project)?.categories ?? [];
  const apply = (one: Filter) => { onChange(one); onClose(); };
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const written = Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>;
    const [least, most] = [written.min_cents!, written.max_cents!].map((text) => (text.trim() ? centsOf(text) : ''));
    const wrong = {
      ...(least === undefined && { min_cents: 'Escribe un monto, por ejemplo 500.00.' }),
      ...(most === undefined && { max_cents: 'Escribe un monto, por ejemplo 500.00.' }),
      ...(typeof least === 'number' && typeof most === 'number' && least > most && { max_cents: 'Debe ser igual o mayor al importe inicial.' }),
      ...(written.from && written.to && written.from > written.to && { to: 'Debe ser igual o posterior a la fecha inicial.' }),
    };
    setErrors(wrong);
    if (Object.keys(wrong).length === 0) apply({ ...noFilter, ...written, min_cents: String(least), max_cents: String(most) });
  }
  const choices = (name: 'type' | 'status', title: string, options: readonly (readonly [string, string])[]) => (
    <fieldset className="cc-choices">
      <legend>{title}</legend>
      <div className="cc-options">{options.map(([value, label]) => <label key={value} className="cc-choice"><input type="radio" name={name} value={value} defaultChecked={filter[name] === value} />{label}</label>)}</div>
    </fieldset>
  );
  return (
    <Sheet open side title="Filtrar movimientos" onClose={onClose}>
      <form className="cc-form" onSubmit={submit} noValidate>
        {seesIncome && choices('type', 'Tipo', types)}
        {choices('status', 'Estado', states)}
        {projects.rows && (
          <SelectField label="Obra" name="project_id" value={project} hint={projects.next.isLeft ? 'Aparecen las primeras 100.' : undefined} onChange={(event) => setProject(event.target.value)}>
            <option value="">Todas</option>
            {projects.rows.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
          </SelectField>
        )}
        {lines.length > 0 && (
          <SelectField key={project} label="Partida" name="budget_category_id" defaultValue={filter.budget_category_id}>
            <option value="">Todas</option>
            {lines.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
          </SelectField>
        )}
        <SelectField label="Categoría" name="category" defaultValue={filter.category}>
          <option value="">Todas</option>
          {Object.entries(seesIncome ? { ...expenseCategories, ...incomeCategories } : expenseCategories).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </SelectField>
        <div className="cc-pair">
          <TextField label="Desde" type="date" name="from" defaultValue={filter.from} />
          <TextField label="Hasta" type="date" name="to" defaultValue={filter.to} error={errors.to} />
        </div>
        <div className="cc-pair">
          <TextField label="Importe desde" inputMode="decimal" name="min_cents" defaultValue={amount(filter.min_cents)} error={errors.min_cents} />
          <TextField label="Importe hasta" inputMode="decimal" name="max_cents" defaultValue={amount(filter.max_cents)} error={errors.max_cents} />
        </div>
        <div className="cc-row">
          <Button variant="secondary" onClick={() => apply(noFilter)}>Limpiar</Button>
          <Button type="submit">Aplicar</Button>
        </div>
      </form>
    </Sheet>
  );
}
