'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useMember } from '@/components/navigation/member';
import { Screen } from '@/components/navigation/screen';
import { momentName } from '@/components/offline/describe';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { DataTable } from '@/components/ui/table';
import { useLoad } from '@/components/use-load';
import { formatDay } from '@/core/shared/dates';
import { toPercent } from '@/core/shared/percent';
import { money } from '../../finanzas/movement-status';
import { canDo, isOpenToSupplier, type Order } from '../order';
import { OrderBadge } from '../order-status';
import { Decide } from './decide';
import { Deliveries } from './deliveries';
import { canShare, Share, type Sharing } from './share';

const left = ({ quantity, received_quantity }: Order['items'][number]) => Math.max(0, Number((Number(quantity) - Number(received_quantity)).toFixed(4)));
/** Of what it costs, so ten nails do not weigh the same as ten tons. */
const receivedShare = ({ items, subtotal_cents }: Order) => (subtotal_cents > 0 ? Math.floor((items.reduce((sum, one) => sum + one.total_cents * Math.min(1, Number(one.received_quantity) / Number(one.quantity)), 0) / subtotal_cents) * 100) : 0);
const channels: Record<string, string> = { whatsapp: 'por WhatsApp', email: 'por correo' };

/** What was asked for, how much of it arrived, and who decided it. */
export function OrderDetail({ id }: { id: string }) {
  const member = useMember();
  const { status, data: order, reload } = useLoad<Order>(`/api/purchase-orders/${id}`);
  const receive = order && ['approved', 'partial'].includes(order.status) && canDo(member, 'order.receive', order) && <Link className="cc-btn cc-btn--primary" href={`/pedidos/recibir?id=${id}`}><Icon name="check" />Registrar entrega</Link>;
  const [sharing, setSharing] = useState<Sharing>();
  const share = order && canShare(member, order) && <Button variant="secondary" onClick={() => setSharing('share')}><Icon name="upload" />Compartir</Button>;
  return (
    <Screen title={order ? (order.folio ?? 'Borrador') : 'Pedido'} subtitle={order && `${order.supplier.name} · ${order.place_name}`} back="/pedidos" needs="order.read" action={(share || receive) && <>{share}{receive}</>}>
      {status === undefined && !order && <LoadingList label="Cargando el pedido" />}
      {status === 404 && <Message title="No encontramos este pedido" detail="Vuelve a la lista para elegir otro." />}
      {status !== undefined && status !== 404 && !order && <LoadProblem status={status} title="No pudimos cargar el pedido" onRetry={reload} />}
      {order && (
        <>
          <section className="cc-card cc-hero" aria-label="Estado">
            <OrderBadge status={order.status} />
            <p><strong className="cc-amount">{money(order.total_cents)}</strong></p>
            <p className="cc-note">Total con IVA{order.supplier.credit_days > 0 && ` · crédito a ${order.supplier.credit_days} días`}</p>
            <p>{order.required_date ? `Se necesita el ${formatDay(order.required_date)}` : 'Sin fecha de entrega'} en {order.place_name}</p>
            {order.status === 'pending_approval' && <p>Lo autoriza {order.required_approver === 'admin' ? 'un Admin' : 'un gerente o un Admin'}.</p>}
            {order.status_reason && <p>Motivo: {order.status_reason}</p>}
            {['partial', 'received', 'closed'].includes(order.status) && <p>Llegó el {receivedShare(order)}% de lo que se pidió.</p>}
            {order.status === 'approved' && <p>Recibido 0% · Sin entregas aún</p>}
          </section>
          <Decide key={`${order.id} ${order.status}`} order={order} onChange={reload} />
          <div className="cc-only-phone">{receive}</div>
          <Share order={order} onChange={reload} open={sharing} setOpen={setSharing} />
          <Materials order={order} />
          {isOpenToSupplier(order) && <Deliveries order={order} onChange={reload} />}
          {order.notes && <section className="cc-card" aria-labelledby="notes"><h2 id="notes">Nota para el proveedor</h2><p>{order.notes}</p></section>}
          <Tracking order={order} />
        </>
      )}
    </Screen>
  );
}

function Materials({ order }: { order: Order }) {
  const isForProject = order.items.some(({ budget_category }) => budget_category);
  return (
    <section className="cc-card">
      <DataTable
        caption="Materiales" rows={order.items} rowKey={(one) => one.id} empty={<p className="cc-note">Este borrador aún no tiene materiales.</p>}
        columns={[
          { key: 'name', header: 'Material', cell: (one) => <Link href={`/proveedores/producto/${one.product_id}`}>{one.product_name}</Link> },
          ...(isForProject ? [{ key: 'category', header: 'Partida', cell: (one: Order['items'][number]) => one.budget_category }] : []),
          { key: 'ordered', header: 'Pedido', numeric: true, cell: (one) => `${one.quantity} ${one.unit}` },
          { key: 'received', header: 'Recibido', numeric: true, cell: (one) => one.received_quantity },
          { key: 'left', header: 'Falta', numeric: true, cell: left },
          { key: 'price', header: 'Precio', numeric: true, cell: (one) => money(one.unit_price_cents) },
          { key: 'total', header: 'Importe', numeric: true, cell: (one) => money(one.total_cents) },
        ]}
      />
      <dl className="cc-facts">
        <div><dt>Subtotal</dt><dd>{money(order.subtotal_cents)}</dd></div>
        <div><dt>IVA {toPercent(order.tax_rate)}%</dt><dd>{money(order.tax_cents)}</dd></div>
        <div className="cc-facts__total"><dt>Total</dt><dd>{money(order.total_cents)}</dd></div>
      </dl>
    </section>
  );
}

function Tracking({ order: { created_at, author, approved_at, approver, shared } }: { order: Order }) {
  const [now] = useState(() => new Date());
  const steps = [['Creado', author, created_at], ['Autorizado', approver, approved_at], [`Compartido ${channels[shared?.channel ?? ''] ?? ''}`.trim(), shared?.by, shared?.at]] as const;
  return (
    <section className="cc-card" aria-labelledby="tracking">
      <h2 id="tracking">Seguimiento</h2>
      <dl className="cc-facts">
        {steps.map(([name, who, at]) => at && <div key={name}><dt>{name}<span className="cc-note cc-block">{who ?? 'Alguien que ya no está'}</span></dt><dd>{momentName(at, now)}</dd></div>)}
      </dl>
    </section>
  );
}
