'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Icon } from '@/components/ui/icon';
import { LoadMore } from '@/components/ui/load-more';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { DataTable } from '@/components/ui/table';
import { useList } from '@/components/use-list';
import { formatDay } from '@/core/shared/dates';
import { money } from '../finanzas/movement-status';
import { OrderBadge, type OrderStatus } from './order-status';

type Listed = { id: string; folio: string | null; status: OrderStatus; supplier: string; place_name: string; required_date: string | null; total_cents: number };
export type Counts = { pending_approval: number; to_receive: number };
type Group = '' | 'draft' | 'received' | keyof Counts;
const groups: [Group, string][] = [['', 'Todos'], ['draft', 'Borradores'], ['pending_approval', 'Por autorizar'], ['to_receive', 'Por recibir'], ['received', 'Recibidos']];
const folio = (one: Listed) => one.folio ?? 'Sin folio';
const needed = ({ required_date }: Listed) => (required_date ? formatDay(required_date) : 'Sin fecha');

/** Every one, or those of a project. */
export function OrderList({ q = '', projectId = '', onCounts }: { q?: string; projectId?: string; onCounts?: (counts: Counts) => void }) {
  const [group, setGroup] = useState<Group>('');
  const { status, rows, first, reload, next } = useList<Listed, undefined, { counts: Counts }>('/api/purchase-orders', { q, project_id: projectId, status: group });
  useEffect(() => { if (first) onCounts?.(first.counts); }, [first, onCounts]);
  const waiting = (one: Group) => (one === 'pending_approval' || one === 'to_receive' ? (first?.counts[one] ?? 0) : 0);
  return (
    <>
      <div className="cc-pills" role="group" aria-label="Estado">
        {groups.map(([value, label]) => <button key={value} type="button" className="cc-pill" aria-pressed={value === group} onClick={() => setGroup(value)}>{label}{waiting(value) > 0 && ` (${waiting(value)})`}</button>)}
      </div>
      {status === undefined && <LoadingList label="Cargando los pedidos" />}
      {status !== undefined && !rows && <LoadProblem status={status} title="No pudimos cargar los pedidos" onRetry={reload} />}
      {rows?.length === 0 && (q || group ? <Message title="Ningún pedido coincide" detail="Prueba con otra búsqueda o elige otro estado." /> : <Message title="Aún no hay pedidos" detail="Pide material y aquí verás cuándo llega y cuánto falta." />)}
      {rows && rows.length > 0 && (
        <>
          <ul className="cc-links cc-only-phone" aria-label="Pedidos">
            {rows.map((one) => (
              <li key={one.id}>
                <Link href={`/pedidos/${one.id}`}>
                  <span><strong>{folio(one)}</strong><span className="cc-note cc-block">{[one.supplier, projectId ? needed(one) : one.place_name, !projectId && one.required_date && formatDay(one.required_date).replace(/ \d{4}$/, '')].filter(Boolean).join(' · ')}</span><OrderBadge status={one.status} /></span>
                  <strong>{money(one.total_cents)}</strong>
                  <Icon name="chevron" />
                </Link>
              </li>
            ))}
          </ul>
          <section className="cc-card cc-only-desktop">
            <DataTable
              caption="Lista" rows={rows} rowKey={(one) => one.id} empty={null}
              columns={[
                { key: 'folio', header: 'Folio', cell: (one) => <Link href={`/pedidos/${one.id}`}>{folio(one)}</Link> },
                { key: 'supplier', header: 'Proveedor', cell: (one) => one.supplier },
                ...(projectId ? [] : [{ key: 'place', header: 'Para', cell: (one: Listed) => one.place_name }]),
                { key: 'needed', header: 'Entrega', cell: needed },
                { key: 'total', header: 'Total con IVA', numeric: true, cell: (one) => money(one.total_cents) },
                { key: 'status', header: 'Estado', cell: (one) => <OrderBadge status={one.status} /> },
              ]}
            />
          </section>
          <LoadMore {...next} />
        </>
      )}
    </>
  );
}
