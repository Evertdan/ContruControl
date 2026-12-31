'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useEffectEvent, useState } from 'react';
import { useOffline } from '@/components/offline/sync';
import { useSent } from '@/components/offline/use-sent';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { StatePanel } from '@/components/ui/states';
import { useSend } from '@/components/use-send';

/** The draft is safe in the phone from the first moment. Once it arrives, it takes its folio if that was asked, unless it had to wait for a signal. */
export function Saved({ operation, id, isToSend }: { operation: string; id: string; isToSend: boolean }) {
  const router = useRouter();
  const { state, problem } = useSent(operation);
  const { problem: refusal, send } = useSend();
  const { state: sync } = useOffline();
  const [hasWaited, setHasWaited] = useState(false);
  if (!hasWaited && state === 'waiting' && sync === 'offline') setHasWaited(true);
  async function submit() {
    // The version is the one of the server: this phone may not have it yet. If it is not a draft, it was already sent and only the answer was lost.
    const order = await send<{ version: number; status: string }>('GET', `/api/purchase-orders/${id}`);
    if (order && (order.status !== 'draft' || (await send('POST', `/api/purchase-orders/${id}/submit`, { version: order.version })))) router.replace(`/pedidos/${id}`);
  }
  const arrive = useEffectEvent(() => { if (isToSend && !hasWaited) void submit(); });
  useEffect(() => { if (state === 'arrived') arrive(); }, [state]);
  if (state === 'refused' || state === 'conflict') {
    return (
      <StatePanel icon="warning" title={state === 'conflict' ? 'Alguien más cambió este pedido' : 'El servidor no aceptó este pedido'} detail={state === 'conflict' ? 'Lo tuyo sigue guardado en este dispositivo.' : `${problem} Sigue guardado en este dispositivo.`}>
        <a className="cc-btn cc-btn--primary" href={`/pedidos/nuevo?id=${id}`}>{state === 'conflict' ? 'Ver qué hacer' : 'Corregir pedido'}</a>
      </StatePanel>
    );
  }
  const hasArrived = state === 'arrived';
  const isSending = hasArrived && isToSend && !hasWaited && !refusal;
  return (
    <StatePanel icon={hasArrived ? 'check' : 'cloud'} title={isSending ? 'Creando el pedido' : hasArrived ? 'Borrador guardado' : 'Guardado en este dispositivo'}
      detail={isSending ? 'Le estamos dando su folio.' : hasArrived ? 'Cuando esté completo, ábrelo para enviarlo.' : 'Subirá como borrador en cuanto haya señal. Después, ábrelo desde Pedidos para enviarlo.'}>
      {refusal && <Alert tone="error" action={<Button variant="tertiary" onClick={() => void submit()}>Reintentar</Button>}>{refusal.message}</Alert>}
      {hasArrived && !isSending && <Link className="cc-btn cc-btn--primary" href={`/pedidos/${id}`}>Ver pedido</Link>}
      {!isSending && <Link className="cc-btn cc-btn--secondary" href="/pedidos">Ver mis pedidos</Link>}
    </StatePanel>
  );
}
