'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useMember } from '@/components/navigation/member';
import { Screen } from '@/components/navigation/screen';
import { BroughtAt } from '@/components/offline/brought-at';
import { useSent } from '@/components/offline/use-sent';
import { useOffline } from '@/components/offline/sync';
import { LoadingList, Message, StatePanel } from '@/components/ui/states';
import { useAskedId } from '@/components/use-asked-id';
import { permissions } from '@/core/shared/permissions';
import { readExpected } from '@/lib/offline/receptions';
import { DeliveryForm } from './delivery-form';

type Found = NonNullable<Awaited<ReturnType<typeof readExpected>>>;
const receivable = ['approved', 'partial', 'received', 'closed'];

/** What arrived of an order, with and without a signal: it is saved in the phone and leaves from there. */
export function Receive() {
  const asked = useAskedId();
  const { store, state, isUnavailable } = useOffline();
  const [found, setFound] = useState<{ id: string; one?: Found }>();
  const [saved, setSaved] = useState<string>();
  useEffect(() => {
    if (store && asked) readExpected(store, asked).then((one) => setFound({ id: asked, one }), () => setFound({ id: asked }));
  }, [store, state, asked]);
  const one = found?.id === asked ? found?.one : undefined;
  const isReady = store && asked !== undefined && (!asked || (found?.id === asked && (one || (state !== undefined && state !== 'syncing'))));
  return (
    <Screen title="Recibir material" subtitle={one?.order.folio} back={asked ? `/pedidos/${asked}` : '/pedidos'} needs="order.receive">
      {isUnavailable ? <Message error title="Este navegador no puede guardar tus capturas" detail="Actualízalo, o sal del modo privado, e intenta de nuevo." />
        : saved ? <Saved id={saved} />
        : !isReady ? <LoadingList label="Preparando la entrega" />
        : !one ? <Message title="No encontramos este pedido" detail="Ábrelo desde la lista de pedidos cuando tengas señal." />
        : !receivable.includes(one.order.status) ? <Message title="Este pedido no se puede recibir" detail={one.order.status === 'cancelled' ? 'Se canceló.' : 'Todavía no está autorizado.'} />
        : <><BroughtAt onlyWithoutSignal /><DeliveryForm key={asked} orderId={asked!} items={one.items} isClosed={one.order.status === 'closed'} onSaved={setSaved} /></>}
    </Screen>
  );
}

function Saved({ id }: { id: string }) {
  const { state, problem } = useSent(id);
  const canSeeStock = Boolean(permissions['inventory.read'][useMember().organization.role]);
  if (state === 'refused' || state === 'conflict') {
    return (
      <StatePanel icon="warning" title="El servidor no aceptó esta entrega" detail={`${problem} Sigue guardada en este dispositivo.`}>
        <Link className="cc-btn cc-btn--primary" href="/pendientes">Ver qué hacer</Link>
      </StatePanel>
    );
  }
  return (
    <StatePanel icon={state === 'arrived' ? 'check' : 'cloud'} title="Entrega registrada" detail={state === 'arrived' ? 'El inventario ya se actualizó.' : 'Guardada en este dispositivo. El inventario se actualiza al subirla.'}>
      <Link className="cc-btn cc-btn--primary" href="/pedidos">Volver a pedidos</Link>
      {canSeeStock && <Link className="cc-btn cc-btn--secondary" href="/inventario">Ver inventario</Link>}
    </StatePanel>
  );
}
