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
import { measure } from '@/core/shared/measure';
import { toPercent } from '@/core/shared/percent';
import { money } from '../../finanzas/movement-status';
import { useIsWide } from '../../inventario/place-picker';
import { canDo, isOpenToSupplier, type Order } from '../order';
import { DeliveryPanel, DeliverySent } from '../recibir/receive';
import { OrderBadge } from '../order-status';
import { canCancel, Decide, type Step } from './decide';
import { Deliveries } from './deliveries';
import { canRepeat, canShare, Share, type Sharing } from './share';

const left = ({ quantity, received_quantity }: Order['items'][number]) => Math.max(0, Number((Number(quantity) - Number(received_quantity)).toFixed(4)));
/** Of what it costs, so ten nails do not weigh the same as ten tons. */
const receivedShare = ({ items, subtotal_cents }: Order) => (subtotal_cents > 0 ? Math.floor((items.reduce((sum, one) => sum + one.total_cents * Math.min(1, Number(one.received_quantity) / Number(one.quantity)), 0) / subtotal_cents) * 100) : 0);
const channels: Record<string, string> = { whatsapp: 'por WhatsApp', email: 'por correo' };

/** What was asked for, how much of it arrived, and who decided it. */
export function OrderDetail({ id }: { id: string }) {
  const member = useMember();
  const { status, data: order, reload } = useLoad<Order>(`/api/purchase-orders/${id}`);
  const isWide = useIsWide();
  const [isReceiving, setIsReceiving] = useState(false);
  const [sent, setSent] = useState<string>();
  const canReceive = order && ['approved', 'partial'].includes(order.status) && canDo(member, 'order.receive', order);
  // A desktop registers it over the order; a phone, on its own page.
  const receive = canReceive && (isWide
    ? <Button aria-haspopup="dialog" onClick={() => setIsReceiving(true)}><Icon name="check" />Registrar entrega</Button>
    : <Link className="cc-btn cc-btn--primary" href={`/pedidos/recibir?id=${id}`}><Icon name="check" />Registrar entrega</Link>);
  const [sharing, setSharing] = useState<Sharing>();
  const [step, setStep] = useState<Step>();
  const share = (label: string) => order && canShare(member, order) && <Button variant="secondary" onClick={() => setSharing('share')}><Icon name="upload" />{label}</Button>;
  const [shareHere, sharePhone] = [share('Compartir'), share(order?.supplier.phone ? 'WhatsApp' : 'Compartir')];
  return (
    <Screen title={order ? (order.folio ?? 'Borrador') : 'Pedido'} subtitle={order && `${order.supplier.name} · ${order.place_name}`} back="/pedidos" needs="order.read" action={(shareHere || receive) && <>{shareHere}{receive}</>} footer={(sharePhone || receive) && <div className={receive ? 'cc-row' : 'cc-row cc-row--fill'}>{sharePhone}{receive}</div>}>
      {status === undefined && !order && <LoadingList label="Cargando el pedido" />}
      {status === 404 && <Message title="No encontramos este pedido" detail="Vuelve a la lista para elegir otro." />}
      {status !== undefined && status !== 404 && !order && <LoadProblem status={status} title="No pudimos cargar el pedido" onRetry={reload} />}
      {order && (
        <>
          {sent && <DeliverySent key={sent} id={sent} onArrived={reload} />}
          {isWide && isReceiving && <DeliveryPanel orderId={id} place={order.place_name} lines={order.items} onCancel={() => setIsReceiving(false)} onSaved={(operation) => { setSent(operation); setIsReceiving(false); }} />}
          <State order={order} onOptions={isOpenToSupplier(order) || canRepeat(member, order) || canCancel(member, order) ? () => setSharing('options') : undefined} />
          <Decide key={`${order.id} ${order.status}`} order={order} onChange={reload} step={step} setStep={setStep} />
          <Share order={order} onChange={reload} open={sharing} setOpen={setSharing} onCancel={canCancel(member, order) ? () => setStep('cancel') : undefined} />
          <div className="cc-company">
            <div className="cc-company__main">
              <Materials order={order} />
              {(isOpenToSupplier(order) || order.receptions.length > 0) && <Deliveries order={order} onChange={reload} />}
              {order.notes && <section className="cc-card" aria-labelledby="notes"><h2 id="notes">Nota para el proveedor</h2><p>{order.notes}</p></section>}
            </div>
            <Tracking order={order} />
          </div>
        </>
      )}
    </Screen>
  );
}

/** The dark card of a phone, and the three figures of a desktop. */
function State({ order, onOptions }: { order: Order; onOptions?: () => void }) {
  const { status, required_date, place_name, supplier } = order;
  const share = receivedShare(order);
  const isArriving = ['partial', 'received', 'closed'].includes(status);
  return (
    <section className="cc-card cc-figures__main cc-order" aria-label="Estado">
      {onOptions && <Button variant="icon" className="cc-only-phone" aria-label="Más opciones" aria-haspopup="dialog" onClick={onOptions}><Icon name="menu" size={24} /></Button>}
      <dl className="cc-facts cc-money">
        <div>
          <dt>Total con IVA</dt>
          <dd><strong className="cc-amount">{money(order.total_cents)}</strong>{supplier.credit_days > 0 && <small className="cc-note">Crédito a {supplier.credit_days} días</small>}</dd>
        </div>
        <div>
          <dt className="cc-view__wide">Entrega</dt>
          <dd>
            {required_date ? <><span className="cc-view__narrow">Entrega el </span><strong>{formatDay(required_date)}</strong></> : <><strong className="cc-view__wide">Sin fecha</strong><span className="cc-view__narrow">Sin fecha de entrega</span></>}
            <span className="cc-view__narrow"> en {place_name}</span>
            <small className="cc-note cc-view__wide">{place_name}</small>
          </dd>
        </div>
        <div className={isArriving || status === 'approved' ? undefined : 'cc-view__wide'}>
          <dt className="cc-view__wide">Recibido</dt>
          <dd>
            <strong className="cc-view__wide">{share}%</strong>
            <small className="cc-note">{isArriving ? `Llegó el ${share}% de lo que se pidió.` : <>{status === 'approved' && <span className="cc-view__narrow">Recibido 0% · </span>}{order.receptions.length > 0 ? 'Sin entregas vigentes' : 'Sin entregas aún'}</>}</small>
          </dd>
        </div>
      </dl>
      <p><OrderBadge status={status} /></p>
      {status === 'pending_approval' && <p>Lo autoriza {order.required_approver === 'admin' ? 'un Admin' : 'un gerente o un Admin'}.</p>}
      {order.status_reason && <p>Motivo: {order.status_reason}</p>}
    </section>
  );
}

function Materials({ order }: { order: Order }) {
  return (
    <section className="cc-card cc-lines">
      <DataTable
        caption="Materiales" rows={order.items} rowKey={(one) => one.id} empty={<p className="cc-note">Este borrador aún no tiene materiales.</p>}
        columns={[
          {
            key: 'name', header: 'Material', cell: (one) => (
              <span className="cc-named">
                <span className="cc-thumb"><Icon name="box" /></span>
                <span className="cc-grow cc-breaks">
                  <Link href={`/proveedores/producto/${one.product_id}`}>{one.product_name}</Link>
                  <span className="cc-note cc-block"><span className="cc-view__narrow">{measure(one.quantity, one.unit)} × </span>{money(one.unit_price_cents)}<span className="cc-view__wide"> por {one.unit}</span></span>
                  {one.budget_category && <span className="cc-note cc-block">Partida: {one.budget_category}</span>}
                  {order.receptions.length > 0 && <span className="cc-note cc-block cc-view__narrow">Llegó {one.received_quantity} · {left(one) === 1 ? 'Falta' : 'Faltan'} {left(one)}</span>}
                </span>
              </span>
            ),
          },
          { key: 'ordered', header: 'Pedido', numeric: true, cell: (one) => measure(one.quantity, one.unit) },
          { key: 'received', header: 'Recibido', numeric: true, cell: (one) => one.received_quantity },
          { key: 'left', header: 'Falta', numeric: true, cell: left },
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
  const steps = [
    [`Compartido ${channels[shared?.channel ?? ''] ?? ''}`.trim(), shared?.by, shared?.at, 'upload', 'neutral'],
    ['Autorizado', approver, approved_at, 'check', 'success'],
    ['Creado', author, created_at, 'file', 'neutral'],
  ] as const;
  return (
    <section className="cc-card cc-list" aria-labelledby="tracking">
      <h2 id="tracking">Seguimiento</h2>
      <ul>
        {steps.map(([name, who, at, icon, tone]) => at && (
          <li key={name}>
            <span className={`cc-list__icon cc-tone--${tone}`}><Icon name={icon} /></span>
            <span className="cc-grow"><strong>{name}</strong><small className="cc-block">{who ?? 'Alguien que ya no está'} · {momentName(at, now)}</small></span>
          </li>
        ))}
      </ul>
    </section>
  );
}
