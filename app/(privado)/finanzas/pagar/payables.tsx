'use client';
import Link from 'next/link';
import { useState } from 'react';
import { ExportList } from '@/components/files/export-list';
import { useMember } from '@/components/navigation/member';
import { Screen } from '@/components/navigation/screen';
import { Badge } from '@/components/ui/badge';
import { TextField } from '@/components/ui/field';
import { Icon } from '@/components/ui/icon';
import { LoadMore } from '@/components/ui/load-more';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { DataTable } from '@/components/ui/table';
import { useAskedId } from '@/components/use-asked-id';
import { useList, useSettled } from '@/components/use-list';
import { formatDay } from '@/core/shared/dates';
import { permissions } from '@/core/shared/permissions';
import { stateOf } from '../cobro/account';
import { money } from '../movement-status';
import type { ListedPayable } from './payable';

type Totals = Record<'pending' | 'overdue' | 'soon', { count: number; cents: number }>;
const views = [['pending', 'Todas'], ['overdue', 'Vencidas'], ['upcoming', 'Próximas'], ['paid', 'Pagadas'], ['cancelled', 'Canceladas']] as const;
const accounts = (count: number) => (count === 1 ? '1 cuenta' : `${count} cuentas`);
const isOwed = ({ status }: ListedPayable) => status === 'open' || status === 'partial';
const dueText = (one: ListedPayable) => (isOwed(one) ? `${one.due === 'overdue' ? 'Venció' : 'Vence'} el ${formatDay(one.due_date)}` : formatDay(one.due_date));
/** What is left while it is owed; afterwards, what it was. */
const amount = (one: ListedPayable) => money(isOwed(one) ? one.pending_cents : one.total_cents);

/** What the company owes, the first to be due on top. From a supplier, only theirs. */
export function Payables() {
  const supplier = useAskedId('proveedor');
  return supplier === undefined ? null : <List supplier={supplier} />;
}

function List({ supplier }: { supplier: string }) {
  const canPay = Boolean(permissions['order.pay'][useMember().organization.role]);
  const [search, setSearch] = useState('');
  const q = useSettled(search.trim());
  const [view, setView] = useState<string>('pending');
  const { status, rows, totals, reload, next } = useList<ListedPayable, Totals>('/api/payables', { q, view, supplier_id: supplier });
  const name = supplier && rows?.[0]?.supplier;
  // Of the whole list: what is here once all of it is, or what the server adds up, which knows no search.
  const whole = !rows ? undefined
    : !next.isLeft ? { count: rows.length, cents: rows.reduce((sum, one) => sum + one.pending_cents, 0) }
    : q ? undefined : view === 'pending' ? totals?.pending : view === 'overdue' ? totals?.overdue : undefined;
  const total = view === 'paid' || view === 'cancelled' ? undefined : whole?.cents;
  const summary = whole && `${accounts(whole.count)} por pagar${total === undefined ? '' : `, ${money(total)}`}.`;
  const exporter = rows && rows.length > 0 && <ExportList type="payables" title="Cuentas por pagar" filters={{ q, view, supplier_id: supplier }} all={{ view: 'all' }} summary={summary} />;
  return (
    <Screen title="Por pagar" subtitle={totals && [name, accounts(totals.pending.count)].filter(Boolean).join(' · ')} back={supplier ? `/proveedores/${supplier}` : '/finanzas'} needs="payable.read" action={exporter || undefined}>
      {exporter && <div className="cc-only-phone"><div className="cc-row">{exporter}</div></div>}
      {totals && (
        <>
          <section className="cc-card cc-hero cc-only-phone" aria-label="Debes">
            <div>
              <span className="cc-note cc-block">Debes</span>
              <strong className="cc-flow__total cc-block">{money(totals.pending.cents)}</strong>
              <span className="cc-note cc-block">{totals.overdue.cents > 0 ? `${money(totals.overdue.cents)} ya vencidos` : totals.pending.cents > 0 && 'Nada vencido'}</span>
            </div>
          </section>
          <div className="cc-only-desktop">
            <dl className="cc-figures">
              {([['Debes', totals.pending], ['Vencido', totals.overdue], ['Vence en 7 días', totals.soon]] as const).map(([label, { count, cents }]) => (
                <div key={label} className="cc-card">
                  <dt>{label}</dt>
                  <dd><strong>{money(cents)}</strong><span className="cc-note cc-block">{accounts(count)}</span></dd>
                </div>
              ))}
            </dl>
          </div>
        </>
      )}
      <TextField label="Buscar por proveedor, obra o pedido" type="search" value={search} maxLength={100} onChange={(event) => setSearch(event.target.value)} />
      <div className="cc-pills" role="group" aria-label="Cuentas">
        {views.map(([value, label]) => <button key={value} type="button" className="cc-pill" aria-pressed={value === view} onClick={() => setView(value)}>{label}</button>)}
      </div>
      {status === undefined && <LoadingList label="Cargando las cuentas" />}
      {status !== undefined && !rows && <LoadProblem status={status} title="No pudimos cargar las cuentas" onRetry={reload} />}
      {rows?.length === 0 && (q || view !== 'pending' ? <Message title="Ninguna cuenta coincide" detail="Prueba con otra búsqueda o elige otras cuentas." /> : <Message title={supplier ? 'No le debes nada a este proveedor' : 'No debes nada'} detail="Al recibir un pedido, su cuenta aparece aquí." />)}
      {rows && rows.length > 0 && (
        <>
          <div className="cc-only-phone">
            <ul className="cc-links" aria-label="Cuentas por pagar">
              {rows.map((one) => (
                <li key={one.id}>
                  <Link href={`/finanzas/pagar/${one.id}`}>
                    <span className={`cc-list__icon cc-tone--${stateOf(one).tone}`}><Icon name="truck" size={24} /><span className="cc-hidden">{stateOf(one).label}</span></span>
                    <span><strong>{one.supplier}</strong><span className="cc-note cc-block">{[one.order_folio, dueText(one)].filter(Boolean).join(' · ')}</span></span>
                    <strong>{amount(one)}</strong>
                    <Icon name="chevron" />
                  </Link>
                </li>
              ))}
            </ul>
          </div>
          <section className="cc-card cc-only-desktop">
            <DataTable
              caption="Cuentas" rows={rows} rowKey={(one) => one.id} empty={null}
              columns={[
                { key: 'supplier', header: 'Proveedor', total: total === undefined ? undefined : 'Total', cell: (one) => <><Link href={`/finanzas/pagar/${one.id}`}>{one.supplier}</Link>{one.project_name && <span className="cc-note cc-block">{one.project_name}</span>}</> },
                { key: 'order', header: 'Pedido', cell: (one) => one.order_id && <Link href={`/pedidos/${one.order_id}`}>{one.order_folio}</Link> },
                { key: 'due', header: 'Vence', cell: (one) => formatDay(one.due_date) },
                { key: 'pending', header: 'Saldo', numeric: true, total: total === undefined ? undefined : money(total), cell: amount },
                { key: 'status', header: 'Estado', cell: (one) => <Badge {...stateOf(one)}>{stateOf(one).label}</Badge> },
                { key: 'action', header: 'Acción', cell: (one) => canPay && isOwed(one) && <Link className="cc-btn cc-btn--secondary" href={`/finanzas/pagar/${one.id}/registrar`} aria-label={`Registrar pago a ${one.supplier}`}>Registrar pago</Link> },
              ]}
            />
          </section>
          <LoadMore {...next} />
        </>
      )}
    </Screen>
  );
}
