'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useMember } from '@/components/navigation/member';
import { Screen } from '@/components/navigation/screen';
import { TextField } from '@/components/ui/field';
import { Icon } from '@/components/ui/icon';
import { LoadMore } from '@/components/ui/load-more';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { useList, useSettled } from '@/components/use-list';
import { permissions } from '@/core/shared/permissions';
import { type ListedMovement, MovementList } from '../movement-list';
import { periodTitle } from '../period';
import { type Filter, noFilter } from './empty-filter';
import { Filters } from './filters';

const quick: { label: string; change: Pick<Filter, 'type' | 'status'>; isIncome?: boolean }[] = [
  { label: 'Todos', change: { type: '', status: '' } }, { label: 'Cobros', change: { type: 'income', status: '' }, isIncome: true },
  { label: 'Gastos', change: { type: 'expense', status: '' }, isIncome: true }, { label: 'Por autorizar', change: { type: '', status: 'pending' } },
];

export function Movements({ initial }: { initial: Partial<Filter> }) {
  const { organization: { role } } = useMember();
  const [search, setSearch] = useState('');
  const q = useSettled(search.trim());
  const [filter, setFilter] = useState<Filter>({ ...noFilter, ...initial });
  const { status, rows, reload, next } = useList<ListedMovement>('/api/transactions', { q, ...filter });
  // Who does not see incomes has nothing to choose between.
  const seesIncome = Boolean(permissions['income.read'][role]);
  const income = permissions['income.create'][role] && <Link className="cc-btn cc-btn--secondary" href="/finanzas/ingreso"><Icon name="add" />Registrar ingreso</Link>;
  return (
    <Screen title="Movimientos" subtitle={filter.from && filter.to ? periodTitle(filter) : undefined} back="/finanzas" needs="expense.read" action={income}>
      <div className="cc-only-phone">{income}</div>
      <div className="cc-row cc-row--search">
        <TextField label="Buscar movimiento o folio" type="search" value={search} maxLength={100} onChange={(event) => setSearch(event.target.value)} />
        <Filters filter={filter} seesIncome={seesIncome} onChange={setFilter} />
      </div>
      <div className="cc-pills" role="group" aria-label="Movimientos">
        {quick.filter(({ isIncome }) => seesIncome || !isIncome).map(({ label, change }) => (
          <button key={label} type="button" className="cc-pill" aria-pressed={change.type === filter.type && change.status === filter.status} onClick={() => setFilter({ ...filter, ...change })}>{label}</button>
        ))}
      </div>
      {status === undefined && <LoadingList label="Cargando los movimientos" />}
      {status !== undefined && !rows && <LoadProblem status={status} title="No pudimos cargar los movimientos" onRetry={reload} />}
      {rows?.length === 0 && (q || Object.values(filter).some(Boolean)
        ? <Message title="Ningún movimiento coincide" detail="Prueba con otra búsqueda o cambia los filtros." />
        : <Message title="Aún no hay movimientos" detail="Aquí aparecen los cobros y los gastos que registres." />)}
      {rows && rows.length > 0 && <MovementList rows={rows} caption="Movimientos" />}
      <LoadMore {...next} />
    </Screen>
  );
}
