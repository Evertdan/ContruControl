'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { PdfSheet } from '@/components/files/pdf-sheet';
import { useMember } from '@/components/navigation/member';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Sheet } from '@/components/ui/sheet';
import { useSend } from '@/components/use-send';
import { orderMessage } from '@/core/orders/domain/order-message';
import { permissions } from '@/core/shared/permissions';
import { formatPhone } from '@/core/shared/contact';
import { canDo, isOpenToSupplier, type Order } from '../order';

type Copy = { id: string; left_out: string[] };
/** Sends the order to the supplier from the phone of the person, and asks for the same again. */
export function Share({ order, onChange }: { order: Order; onChange: () => void }) {
  const member = useMember();
  const router = useRouter();
  const { busy, problem, send } = useSend();
  const [open, setOpen] = useState<'share' | 'pdf'>();
  // The same while it is open: a lost answer does not make two.
  const [copyId] = useState(() => crypto.randomUUID());
  const [copy, setCopy] = useState<Copy>();
  const isOpen = isOpenToSupplier(order);
  const canShare = isOpen && canDo(member, 'order.share', order);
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
      <div className="cc-row">
        {canShare && <Button variant="secondary" onClick={() => setOpen('share')}>Compartir</Button>}
        {isOpen && !canShare && <Button variant="secondary" onClick={() => setOpen('pdf')}>Ver PDF</Button>}
        {order.folio && permissions['order.create'][member.organization.role] && <Button variant="tertiary" busy={busy} onClick={() => void repeat()}>Repetir pedido</Button>}
      </div>
      {open === 'share' && message && (
        <Sheet open title={`Compartir ${order.folio}`} onClose={() => setOpen(undefined)}>
          <p>{message.message}</p>
          <div className="cc-form">
            {order.supplier.phone && <a className="cc-btn cc-btn--primary" href={message.whatsapp} target="_blank" rel="noreferrer" onClick={() => void note('whatsapp')}>WhatsApp a {formatPhone(order.supplier.phone)}</a>}
            <a className="cc-btn cc-btn--secondary" href={message.email} onClick={() => void note('email')}>Correo{order.supplier.email && ` a ${order.supplier.email}`}</a>
            <Button variant="secondary" onClick={() => setOpen('pdf')}>Ver y compartir PDF</Button>
          </div>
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
