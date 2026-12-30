'use client';
import Link from 'next/link';
import { type ComponentProps, useEffect, useState } from 'react';
import { useMember } from '@/components/navigation/member';
import { Screen } from '@/components/navigation/screen';
import { BroughtAt } from '@/components/offline/brought-at';
import { type Sent, useSent } from '@/components/offline/use-sent';
import { useOffline } from '@/components/offline/sync';
import { Alert } from '@/components/ui/alert';
import { Sheet } from '@/components/ui/sheet';
import { LoadingList, Message, StatePanel } from '@/components/ui/states';
import { useAskedId } from '@/components/use-asked-id';
import { permissions } from '@/core/shared/permissions';
import { readExpected } from '@/lib/offline/receptions';
import { DeliveryForm, type Panel } from './delivery-form';

type Found = NonNullable<Awaited<ReturnType<typeof readExpected>>>;
const receivable = ['approved', 'partial', 'received', 'closed'];

/** An order as this phone knows it, read again each time that the sync advances. */
function useExpected(asked: string | undefined) {
  const { store, state, isUnavailable } = useOffline();
  const [found, setFound] = useState<{ id: string; one?: Found }>();
  useEffect(() => {
    if (store && asked) readExpected(store, asked).then((one) => setFound({ id: asked, one }), () => setFound({ id: asked }));
  }, [store, state, asked]);
  const one = found?.id === asked ? found?.one : undefined;
  const isReady = store && asked !== undefined && (!asked || (found?.id === asked && (one || (state !== undefined && state !== 'syncing'))));
  return { one, isReady, isUnavailable };
}

type ExpectingProps = { orderId: string | undefined; expected: ReturnType<typeof useExpected>; panel?: Panel; onSaved: (operation: string) => void };
/** The form of a delivery, or why there is none. */
function Expecting({ orderId, expected: { one, isReady, isUnavailable }, panel, onSaved }: ExpectingProps) {
  if (isUnavailable) return <Message error title="Este navegador no puede guardar tus capturas" detail="Actualízalo, o sal del modo privado, e intenta de nuevo." />;
  if (!isReady) return <LoadingList label="Preparando la entrega" />;
  if (!one) return <Message title="No encontramos este pedido" detail="Ábrelo desde la lista de pedidos cuando tengas señal." />;
  if (!receivable.includes(one.order.status)) return <Message title="Este pedido no se puede recibir" detail={one.order.status === 'cancelled' ? 'Se canceló.' : 'Todavía no está autorizado.'} />;
  return <><BroughtAt onlyWithoutSignal /><DeliveryForm key={orderId} orderId={orderId!} items={one.items} isClosed={one.order.status === 'closed'} panel={panel} onSaved={onSaved} /></>;
}

/** What arrived of an order, with and without a signal: it is saved in the phone and leaves from there. */
export function Receive() {
  const asked = useAskedId();
  const expected = useExpected(asked);
  const [saved, setSaved] = useState<string>();
  return (
    <Screen title="Recibir material" subtitle={expected.one?.order.folio} back={asked ? `/pedidos/${asked}` : '/pedidos'} needs="order.receive">
      {saved ? <Saved id={saved} /> : <Expecting orderId={asked} expected={expected} onSaved={setSaved} />}
    </Screen>
  );
}

/** The same form over the order, on a desktop. */
export function DeliveryPanel({ orderId, ...props }: Panel & { orderId: string; onSaved: ComponentProps<typeof DeliveryForm>['onSaved'] }) {
  const expected = useExpected(orderId);
  const { onSaved, ...panel } = props;
  return (
    <Sheet open side title="Registrar entrega" onClose={panel.onCancel}>
      <Expecting orderId={orderId} expected={expected} panel={panel} onSaved={onSaved} />
    </Sheet>
  );
}

const refused = 'El servidor no aceptó esta entrega';
const kept = (problem: string | undefined) => `${problem} Sigue guardada en este dispositivo.`;
const detailOf = (state: Sent['state']) => (state === 'arrived' ? 'El inventario ya se actualizó.' : 'Guardada en este dispositivo. El inventario se actualiza al subirla.');

/** What happened with a delivery registered from the panel, over the order that it belongs to. */
export function DeliverySent({ id, onArrived }: { id: string; onArrived: () => void }) {
  const { state, problem } = useSent(id);
  useEffect(() => { if (state === 'arrived') onArrived(); }, [state, onArrived]);
  if (state === 'refused' || state === 'conflict') return <Alert tone="error" action={<Link className="cc-btn cc-btn--secondary" href="/pendientes">Ver qué hacer</Link>}>{refused}. {kept(problem)}</Alert>;
  return <Alert tone={state === 'arrived' ? 'success' : 'info'}>Entrega registrada. {detailOf(state)}</Alert>;
}

function Saved({ id }: { id: string }) {
  const { state, problem } = useSent(id);
  const canSeeStock = Boolean(permissions['inventory.read'][useMember().organization.role]);
  if (state === 'refused' || state === 'conflict') {
    return (
      <StatePanel icon="warning" title={refused} detail={kept(problem)}>
        <Link className="cc-btn cc-btn--primary" href="/pendientes">Ver qué hacer</Link>
      </StatePanel>
    );
  }
  return (
    <StatePanel icon={state === 'arrived' ? 'check' : 'cloud'} title="Entrega registrada" detail={detailOf(state)}>
      <Link className="cc-btn cc-btn--primary" href="/pedidos">Volver a pedidos</Link>
      {canSeeStock && <Link className="cc-btn cc-btn--secondary" href="/inventario">Ver inventario</Link>}
    </StatePanel>
  );
}
