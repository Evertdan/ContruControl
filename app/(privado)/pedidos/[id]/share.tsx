'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { PdfSheet } from '@/components/files/pdf-sheet';
import { useMember } from '@/components/navigation/member';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Icon, type IconName } from '@/components/ui/icon';
import { Sheet } from '@/components/ui/sheet';
import { useSend } from '@/components/use-send';
import { orderMessage } from '@/core/orders/domain/order-message';
import { permissions } from '@/core/shared/permissions';
import { formatPhone } from '@/core/shared/contact';
import { canDo, isOpenToSupplier, type Order } from '../order';

type Copy = { id: string; left_out: string[] };
export type Sharing = 'share' | 'pdf' | 'options' | undefined;
export const canRepeat = ({ organization }: Parameters<typeof canDo>[0], { folio }: Order) => Boolean(folio && permissions['order.create'][organization.role]);
export const canShare = (member: Parameters<typeof canDo>[0], order: Order) => isOpenToSupplier(order) && canDo(member, 'order.share', order);
/** Sends the order to the supplier from the phone of the person, and asks for the same again. */
export function Share({ order, onChange, open, setOpen, onCancel }: { order: Order; onChange: () => void; /** Its button is beside the title, or at the foot of a phone. */ open: Sharing; setOpen: (open: Sharing) => void; /** Only for who can do it. */ onCancel?: () => void }) {
  const member = useMember();
  const router = useRouter();
  const { busy, problem, send } = useSend();
  // The same while it is open: a lost answer does not make two.
  const [copyId] = useState(() => crypto.randomUUID());
  const [copy, setCopy] = useState<Copy>();
  const isOpen = isOpenToSupplier(order);
  const isShareable = canShare(member, order);
  const message = order.folio ? orderMessage({ ...order, folio: order.folio }) : undefined;
  /** The link already opened by itself: this only notes it, and a failure does not stop anybody. */
  const note = async (channel: 'whatsapp' | 'email') => { if (await send('POST', `/api/purchase-orders/${order.id}/share`, { channel })) onChange(); setOpen(undefined); };
  async function repeat() {
    const made = await send<Copy>('POST', `/api/purchase-orders/${order.id}/duplicate`, { id: copyId });
    if (!made) return;
    if (made.left_out.length > 0) setCopy(made);
    else router.push(`/pedidos/${made.id}`);
  }
  return (
    <>
      {problem && <Alert tone="error">{problem.message}</Alert>}
      <div className="cc-only-desktop">
        <div className="cc-row">
          {isOpen && !isShareable && <Button variant="secondary" onClick={() => setOpen('pdf')}>Ver PDF</Button>}
          {canRepeat(member, order) && <Button variant="tertiary" busy={busy} onClick={() => void repeat()}>Repetir pedido</Button>}
        </div>
      </div>
      {open === 'options' && (
        <Sheet open title={order.folio ?? 'Borrador'} onClose={() => setOpen(undefined)}>
          <ul className="cc-links">
            {isOpen && <Row icon="file" name="Ver PDF" detail="Orden de compra" onClick={() => setOpen('pdf')} />}
            {canRepeat(member, order) && <Row icon="add" name="Repetir pedido" detail="Copia los materiales" onClick={() => { setOpen(undefined); void repeat(); }} />}
            {onCancel && <Row icon="close" tone="error" name="Cancelar pedido" detail="Pide el motivo" onClick={() => { setOpen(undefined); onCancel(); }} />}
          </ul>
        </Sheet>
      )}
      {open === 'share' && message && (
        <Sheet open title="Compartir pedido" onClose={() => setOpen(undefined)}>
          <p>{message.message}</p>
          <ul className="cc-links">
            {order.supplier.phone && <Row icon="upload" tone="success" name="WhatsApp" detail={[order.supplier.contact_name, formatPhone(order.supplier.phone)].filter(Boolean).join(', ')} href={message.whatsapp} onClick={() => void note('whatsapp')} />}
            <Row icon="file" name="Correo" detail={order.supplier.email ?? 'Abre el mensaje listo'} href={message.email} onClick={() => void note('email')} />
            <Row icon="download" name="Ver PDF" detail="Orden de compra" onClick={() => setOpen('pdf')} />
          </ul>
          <p className="cc-note">El mensaje se abre listo y tú decides si lo envías. Para mandar el PDF, compártelo o adjúntalo.</p>
        </Sheet>
      )}
      {open === 'pdf' && <PdfSheet title="Orden de compra" address={`/api/purchase-orders/${order.id}/pdf`} gone="No encontramos este pedido." name={`${order.folio} ${order.supplier.name}`} onClose={() => setOpen(undefined)} />}
      {copy && (
        <Sheet open title="Pedido repetido" onClose={() => setCopy(undefined)}>
          <p>Lo guardamos como borrador, con los precios de hoy. Quedó fuera lo que el proveedor ya no vende: {copy.left_out.join(', ')}.</p>
          <Button onClick={() => router.push(`/pedidos/${copy.id}`)}>Ver el borrador</Button>
        </Sheet>
      )}
    </>
  );
}

function Row({ icon, tone = 'neutral', name, detail, href, onClick }: { icon: IconName; tone?: 'neutral' | 'success' | 'error'; name: string; detail: string; href?: string; onClick: () => void }) {
  const said = <><span className={`cc-list__icon cc-tone--${tone}`}><Icon name={icon} /></span><span><strong>{name}</strong> <span className="cc-note cc-breaks">{detail}</span></span><Icon name="chevron" /></>;
  return <li>{href ? <a href={href} target={href.startsWith('http') ? '_blank' : undefined} rel="noreferrer" onClick={onClick}>{said}</a> : <button type="button" onClick={onClick}>{said}</button>}</li>;
}
