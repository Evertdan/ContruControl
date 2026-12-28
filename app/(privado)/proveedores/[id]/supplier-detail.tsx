'use client';
import Link from 'next/link';
import { useState } from 'react';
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
import { creditOf, type Supplier } from '../supplier-form';
import { Prices } from './prices';

type Order = { id: string; folio: string | null; status: OrderStatus; created_on: string; total_cents: number };
type Detail = Supplier & { money?: { purchases_cents: number; owed_cents: number; next_due_date: string | null }; orders?: { count: number; latest: Order[] }; price_request: { message: string } };

export function SupplierDetail({ id }: { id: string }) {
  const { organization: { role } } = useMember();
  const { status, data: supplier, reload } = useLoad<Detail>(`/api/suppliers/${id}`);
  const { busy, problem, send, forget } = useSend();
  const [isArchiving, setIsArchiving] = useState(false);
  const [canEdit, canArchive] = [permissions['supplier.update'][role], permissions['supplier.archive'][role]];
  async function archive(action: 'archive' | 'unarchive') {
    const saved = await send('POST', `/api/suppliers/${id}/${action}`);
    setIsArchiving(false);
    if (saved) reload();
  }
  const facts = supplier && [['Contacto', supplier.contact_name], ['Teléfono', formatPhone(supplier.phone)], ['Qué vende', supplier.categories.join(', ')], ['Crédito', supplier.credit_days ? `${creditOf(supplier)}, desde que entrega` : creditOf(supplier)], ['Correo', supplier.email], ['Ciudad', supplier.city], ['Dirección', supplier.address], ['Notas', supplier.notes]].filter(([, value]) => value);
  const actions = supplier?.archived_at === null && (
    <>
      {canEdit && <Link className="cc-btn cc-btn--secondary" href={`/proveedores/${id}/editar`}>Editar proveedor</Link>}
      {permissions['order.create'][role] && <Link className="cc-btn cc-btn--primary" href={`/pedidos/nuevo?proveedor=${id}`}><Icon name="add" />Hacer pedido</Link>}
    </>
  );
  return (
    <Screen title={supplier?.name ?? 'Proveedor'} subtitle={supplier?.city ?? undefined} back="/proveedores" needs="supplier.read" action={actions}>
      {problem && <Alert tone="error">{problem.message}</Alert>}
      {status === undefined && !supplier && <LoadingList label="Cargando al proveedor" />}
      {status === 404 && <Message title="No encontramos este proveedor" detail="Vuelve a la lista para elegir otro." />}
      {status !== undefined && status !== 404 && !supplier && <LoadProblem status={status} title="No pudimos cargar a este proveedor" onRetry={reload} />}
      {supplier && (
        <>
          {supplier.archived_at && <Alert tone="info" action={canArchive && <Button variant="tertiary" busy={busy} onClick={() => void archive('unarchive')}>Restaurar</Button>}>Este proveedor está archivado. Sus pedidos y cuentas conservan su nombre.</Alert>}
          <Contact client={supplier} title="Mensaje al proveedor" text={supplier.price_request.message} />
          {supplier.money && <Owed money={supplier.money} />}
          {supplier.money && supplier.money.owed_cents > 0 && permissions['payable.read'][role] && <Link href={`/finanzas/pagar?proveedor=${id}`}>Ver lo que le debes</Link>}
          <section className="cc-card" aria-labelledby="data">
            <h2 id="data">Datos</h2>
            <dl className="cc-facts">{facts!.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
          </section>
          <Prices supplierId={id} isArchived={Boolean(supplier.archived_at)} />
          {supplier.orders && <Orders {...supplier.orders} />}
          {supplier.archived_at === null && (
            <div className="cc-row">
              <div className="cc-only-phone"><div className="cc-row">{actions}</div></div>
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

function Owed({ money: { purchases_cents, owed_cents, next_due_date } }: { money: NonNullable<Detail['money']> }) {
  return (
    <dl className="cc-figures">
      <div className="cc-card"><dt>Compras</dt><dd>{money(purchases_cents)}<small className="cc-note cc-block">Lo recibido, con IVA</small></dd></div>
      <div className="cc-card"><dt>Le debes</dt><dd>{money(owed_cents)}<small className="cc-note cc-block">{next_due_date ? `Vence el ${formatDay(next_due_date)}` : 'Con IVA'}</small></dd></div>
    </dl>
  );
}

function Orders({ count, latest }: NonNullable<Detail['orders']>) {
  return (
    <section className="cc-section" aria-labelledby="orders">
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
