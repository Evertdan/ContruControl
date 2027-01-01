'use client';
import Link from 'next/link';
import { useState, useSyncExternalStore } from 'react';
import { useMember } from '@/components/navigation/member';
import { Screen } from '@/components/navigation/screen';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Icon } from '@/components/ui/icon';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { DataTable } from '@/components/ui/table';
import { useLoad } from '@/components/use-load';
import { useSend } from '@/components/use-send';
import { formatPhone } from '@/core/shared/contact';
import { formatDay } from '@/core/shared/dates';
import { permissions } from '@/core/shared/permissions';
import { Contact } from '../../clientes/[id]/contact';
import { money } from '../../finanzas/movement-status';
import { OrderBadge, type OrderStatus } from '../../pedidos/order-status';
import type { Supplier } from '../supplier-form';
import { Prices } from './prices';

type Order = { id: string; folio: string | null; status: OrderStatus; created_on: string; total_cents: number };
type Detail = Supplier & { money?: { purchases_cents: number; owed_cents: number; next_due_date: string | null }; orders?: { count: number; latest: Order[] }; price_request: { message: string } };

const wide = () => matchMedia('(min-width: 1024px)');
const onResize = (changed: () => void) => {
  const query = wide();
  query.addEventListener('change', changed);
  return () => query.removeEventListener('change', changed);
};

export function SupplierDetail({ id }: { id: string }) {
  const { organization: { role } } = useMember();
  const { status, data: supplier, reload } = useLoad<Detail>(`/api/suppliers/${id}`);
  const { busy, problem, send, forget } = useSend();
  const [isArchiving, setIsArchiving] = useState(false);
  // The header of a phone has room only for the city; a desktop says who to look for.
  const isWide = useSyncExternalStore(onResize, () => wide().matches, () => false);
  const [canEdit, canArchive] = [permissions['supplier.update'][role], permissions['supplier.archive'][role]];
  async function archive(action: 'archive' | 'unarchive') {
    const saved = await send('POST', `/api/suppliers/${id}/${action}`);
    setIsArchiving(false);
    if (saved) reload();
  }
  const facts = supplier && [['Qué vende', supplier.categories.join(', ')], ['Correo', supplier.email], ['Dirección', supplier.address], ['Notas', supplier.notes]].filter(([, value]) => value);
  const who = supplier && (isWide ? [supplier.contact_name, formatPhone(supplier.phone), supplier.city].filter(Boolean).join(' · ') : supplier.city);
  const isActive = supplier?.archived_at === null;
  const edit = isActive && canEdit && <Link className="cc-btn cc-btn--secondary" href={`/proveedores/${id}/editar`}>Editar</Link>;
  const order = isActive && permissions['order.create'][role] && <Link className="cc-btn cc-btn--primary" href={`/pedidos/nuevo?proveedor=${id}`}><Icon name="add" />Hacer pedido</Link>;
  const contact = (isFilled: boolean) => supplier && <Contact client={supplier} title="Mensaje al proveedor" text={supplier.price_request.message} isFilled={isFilled} />;
  return (
    <Screen title={supplier?.name ?? 'Proveedor'} subtitle={who || undefined} back="/proveedores" needs="supplier.read" footer={order || undefined} action={supplier && <>{contact(false)}{edit}{order}</>}>
      {problem && <Alert tone="error">{problem.message}</Alert>}
      {status === undefined && !supplier && <LoadingList label="Cargando al proveedor" />}
      {status === 404 && <Message title="No encontramos este proveedor" detail="Vuelve a la lista para elegir otro." />}
      {status !== undefined && status !== 404 && !supplier && <LoadProblem status={status} title="No pudimos cargar a este proveedor" onRetry={reload} />}
      {supplier && (
        <>
          {supplier.archived_at && <Alert tone="info" action={canArchive && <Button variant="tertiary" busy={busy} onClick={() => void archive('unarchive')}>Restaurar</Button>}>Este proveedor está archivado. Sus pedidos y cuentas conservan su nombre.</Alert>}
          <div className="cc-only-phone">{contact(true)}</div>
          <Figures supplier={supplier} />
          <Prices supplierId={id} isArchived={Boolean(supplier.archived_at)} />
          {supplier.orders && <Orders {...supplier.orders} />}
          {facts!.length > 0 && (
            <section className="cc-card cc-section" aria-labelledby="data">
              <h2 id="data">Datos</h2>
              <dl className="cc-facts">{facts!.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
            </section>
          )}
          {supplier.money && supplier.money.owed_cents > 0 && permissions['payable.read'][role] && <Link className="cc-link" href={`/finanzas/pagar?proveedor=${id}`}>Ver lo que le debes</Link>}
          {isActive && (
            <div className="cc-row">
              {edit && <div className="cc-only-phone">{edit}</div>}
              {canArchive && <Button variant="tertiary" onClick={() => { forget(); setIsArchiving(true); }}>Archivar</Button>}
            </div>
          )}
          <ConfirmDialog open={isArchiving} title="Archivar proveedor" confirm="Archivar" busy={busy} onConfirm={() => void archive('archive')} onClose={() => { if (!busy) setIsArchiving(false); }}>
            <p>{supplier.name} deja de aparecer en tu directorio. Lo que le debes sigue en tus cuentas, y puedes restaurarlo.</p>
          </ConfirmDialog>
        </>
      )}
    </Screen>
  );
}

/** Rows of a phone, columns of a desktop, where the contact and the number of orders are said elsewhere. */
function Figures({ supplier: { contact_name, credit_days, money: owing, orders } }: { supplier: Detail }) {
  const due = owing?.next_due_date ? `Vence el ${formatDay(owing.next_due_date)}` : undefined;
  const count = orders && (orders.count === 1 ? '1 pedido' : `${orders.count} pedidos`);
  const credit = credit_days === 0 ? 'De contado' : credit_days === 1 ? '1 día' : `${credit_days} días`;
  return (
    <section className="cc-card cc-section" aria-label="Importes">
      <dl className="cc-facts cc-owed">
        <div className="cc-only-phone"><dt>Contacto</dt><dd>{contact_name}</dd></div>
        {owing && <div><dt>Compras</dt><dd>{money(owing.purchases_cents)}<small className="cc-note cc-only-desktop">{count ? `${count}, con IVA` : 'Con IVA'}</small></dd></div>}
        {orders && <div className={owing ? 'cc-only-phone' : undefined}><dt>Pedidos</dt><dd>{orders.count}</dd></div>}
        <div className="cc-owed__credit"><dt>Crédito</dt><dd>{credit}{credit_days > 0 && <small className="cc-note cc-only-desktop">Desde que entrega</small>}</dd></div>
        {owing && <div><dt>Le debes</dt><dd>{money(owing.owed_cents)}<small className="cc-note cc-only-desktop">{due ?? 'Con IVA'}</small></dd></div>}
      </dl>
      {owing && <p className="cc-note cc-only-phone">{due ? `Con IVA. ${due}.` : 'Compras y deuda con IVA.'}</p>}
    </section>
  );
}

function Orders({ count, latest }: NonNullable<Detail['orders']>) {
  return (
    <section className="cc-card cc-section" aria-labelledby="orders">
      <h2 id="orders">Pedidos{count > 0 && ` (${count})`}</h2>
      <DataTable
        caption="Pedidos al proveedor" rows={latest} rowKey={(one) => one.id} empty={<p className="cc-note">Aún no le has pedido material.</p>}
        columns={[
          { key: 'folio', header: 'Pedido', cell: (one) => <Link href={`/pedidos/${one.id}`}>{one.folio ?? 'Borrador'}</Link> },
          { key: 'day', header: 'Fecha', cell: (one) => formatDay(one.created_on) },
          { key: 'total', header: 'Total con IVA', numeric: true, cell: (one) => money(one.total_cents) },
          { key: 'status', header: 'Estado', cell: (one) => <OrderBadge status={one.status} /> },
        ]}
      />
      {count > latest.length && <p className="cc-note">Aparecen los {latest.length} más recientes.</p>}
    </section>
  );
}
