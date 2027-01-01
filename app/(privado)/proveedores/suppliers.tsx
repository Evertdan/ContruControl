'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useMember } from '@/components/navigation/member';
import { Screen } from '@/components/navigation/screen';
import { TextField } from '@/components/ui/field';
import { Icon } from '@/components/ui/icon';
import { LoadMore } from '@/components/ui/load-more';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { DataTable } from '@/components/ui/table';
import { useList, useSettled } from '@/components/use-list';
import { permissions } from '@/core/shared/permissions';
import { money } from '../finanzas/movement-status';
import { Filters, noFilter } from './filters';
import { creditOf, type Supplier } from './supplier-form';

type Listed = Supplier & { purchases_cents?: number; owed_cents?: number };
type Totals = { count: number; purchases_cents?: number; owed_cents?: number };
const sells = ({ categories }: Supplier) => categories.join(', ') || 'Sin categoría';

/** The directory. The amounts only arrive for who sees costs. */
export function Suppliers() {
  const { organization: { role } } = useMember();
  const seesMoney = Boolean(permissions['project.read_costs'][role]);
  const [search, setSearch] = useState('');
  const q = useSettled(search.trim());
  const [filter, setFilter] = useState(noFilter);
  const isFiltered = Boolean(q || filter.balance || filter.category || filter.archived);
  const { status, rows, first, totals, reload, next } = useList<Listed, Totals, { categories: string[] }>('/api/suppliers', { q, ...filter });
  const actions = (
    <>
      <Link className="cc-btn cc-btn--secondary" href="/proveedores/comparar"><Icon name="chart" />Comparar precios</Link>
      {permissions['supplier.create'][role] && <Link className="cc-btn cc-btn--primary" href="/proveedores/nuevo"><Icon name="add" />Agregar proveedor</Link>}
    </>
  );
  return (
    <Screen title="Proveedores" subtitle={totals && (totals.count === 1 ? '1 proveedor' : `${totals.count} proveedores`)} needs="supplier.read" action={actions}>
      <div className="cc-row cc-row--search">
        <TextField label="Buscar por nombre o lo que venden" type="search" value={search} maxLength={100} onChange={(event) => setSearch(event.target.value)} />
        <Filters filter={filter} categories={first?.categories ?? []} seesMoney={seesMoney} onChange={setFilter} />
      </div>
      {status === undefined && <LoadingList label="Cargando tus proveedores" />}
      {status !== undefined && !rows && <LoadProblem status={status} title="No pudimos cargar tus proveedores" onRetry={reload} />}
      {rows?.length === 0 && (isFiltered ? <Message title="Ningún proveedor coincide" detail="Prueba con otra búsqueda o cambia los filtros." /> : <Message title="Aún no tienes proveedores" detail="Agrega el primero para guardar sus precios y pedirle material." />)}
      {rows && rows.length > 0 && (
        <>
          <ul className="cc-links cc-only-phone" aria-label="Proveedores">
            {rows.map((one) => (
              <li key={one.id}>
                <Link href={`/proveedores/${one.id}`}><Icon name="truck" /><span><strong>{one.name}</strong><span className="cc-note cc-block">{sells(one)} · {creditOf(one)}</span></span>{Boolean(one.owed_cents) && <strong><span className="cc-hidden">Le debes </span>{money(one.owed_cents!)}</strong>}<Icon name="chevron" /></Link>
              </li>
            ))}
          </ul>
          <section className="cc-card cc-only-desktop">
            <DataTable
              caption="Directorio" rows={rows} rowKey={(one) => one.id} empty={null}
              columns={[
                { key: 'name', header: 'Proveedor', total: seesMoney && 'Total', cell: (one) => <Link href={`/proveedores/${one.id}`}>{one.name}</Link> },
                { key: 'sells', header: 'Qué vende', cell: sells },
                { key: 'credit', header: 'Crédito', cell: creditOf },
                ...(seesMoney ? [
                  { key: 'purchases', header: 'Compras', numeric: true, total: money(totals?.purchases_cents ?? 0), cell: (one: Listed) => money(one.purchases_cents ?? 0) },
                  { key: 'owed', header: 'Le debes', numeric: true, total: money(totals?.owed_cents ?? 0), cell: (one: Listed) => money(one.owed_cents ?? 0) },
                ] : []),
              ]}
            />
          </section>
          <LoadMore {...next} />
        </>
      )}
      <div className="cc-only-phone">{actions}</div>
    </Screen>
  );
}
