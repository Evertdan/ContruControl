'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { Screen } from '@/components/navigation/screen';
import { useOffline, useRecords } from '@/components/offline/sync';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { LoadingList, Message, StatePanel } from '@/components/ui/states';
import { useAskedId } from '@/components/use-asked-id';
import { keepAsCopy, readOrder } from '@/lib/offline/orders';
import type { OrderStatus } from '../order-status';
import { OrderForm, type Place, type Product, type Supplier } from './order-form';
import { Saved } from './saved';

type Found = NonNullable<Awaited<ReturnType<typeof readOrder>>>;

/** A new one, or a draft that was started before with `id`. It opens and saves the same with and without a signal. */
export function NewOrder() {
  const asked = useAskedId();
  const { store, state, isUnavailable, syncNow } = useOffline();
  const [suppliers, products, places] = [useRecords<Supplier>('supplier'), useRecords<Product>('product'), useRecords<Place>('place')];
  const known = useRecords<{ id: string; status: OrderStatus }>('purchase_order')?.find(({ id }) => id === asked);
  const [found, setFound] = useState<{ id: string; one?: Found }>();
  const hasLooked = useRef(false);
  const [saved, setSaved] = useState<{ operation: string; id: string; isToSend: boolean }>();
  useEffect(() => {
    if (!store || !asked) return;
    readOrder(store, asked).then((one) => {
      // It may have just been made in the server: it is looked for once before saying that it does not exist.
      if (one || hasLooked.current || !navigator.onLine) return setFound({ id: asked, one });
      hasLooked.current = true;
      syncNow();
    }, () => setFound({ id: asked }));
  }, [store, state, syncNow, asked]);
  // Saving goes at the foot of a phone and beside the title of a desktop, outside the form.
  const [footer, setFooter] = useState<HTMLElement | null>(null);
  const [action, setAction] = useState<HTMLElement | null>(null);
  const draft = found?.id === asked ? found?.one : undefined;
  const isReady = store && suppliers && products && places && asked !== undefined && (!asked || found?.id === asked) && (places.length > 0 || (state !== undefined && state !== 'syncing'));
  return (
    <Screen title={asked ? 'Editar pedido' : 'Nuevo pedido'} back="/pedidos" needs="order.create" footer={<div className="cc-slot" ref={setFooter} />} action={<div className="cc-slot" ref={setAction} />}>
      {isUnavailable ? <Message error title="Este navegador no puede guardar tus capturas" detail="Actualízalo, o sal del modo privado, e intenta de nuevo." />
        : saved ? <Saved key={saved.operation} {...saved} />
        : !isReady ? <LoadingList label="Preparando el pedido" />
        : asked && !draft ? <Message title="No encontramos este borrador" detail="Ábrelo desde la lista de pedidos cuando tengas señal." />
        : draft?.state === 'conflict' ? <Conflict id={asked} />
        : known && known.status !== 'draft' ? <Message title="Este pedido ya no es un borrador" detail="Para cambiarlo, ábrelo y elige Editar." />
        : suppliers.every(({ archived_at }) => archived_at) ? <Message title="Aún no tienes proveedores" detail="Registra uno con sus precios para pedirle material." />
        : <OrderForm key={asked} draft={draft?.draft} suppliers={suppliers} products={products} places={places} slots={{ footer, action }} onSaved={setSaved} />}
    </Screen>
  );
}

/** Somebody saved the same draft first, and theirs stays. */
function Conflict({ id }: { id: string }) {
  const router = useRouter();
  const { store, syncNow } = useOffline();
  const [hasFailed, setHasFailed] = useState(false);
  async function keep() {
    try {
      const copy = await keepAsCopy(store!, id);
      syncNow();
      router.replace(`/pedidos/nuevo?id=${copy}`);
    } catch { setHasFailed(true); }
  }
  return (
    <StatePanel icon="warning" title="Alguien más cambió este pedido" detail="Se quedó lo que guardó la otra persona. Lo tuyo sigue en este dispositivo y puedes guardarlo como otro pedido.">
      {hasFailed && <Alert tone="error">No pudimos guardar el cambio en este dispositivo. Intenta de nuevo.</Alert>}
      <Button onClick={() => void keep()}>Guardar lo mío como otro pedido</Button>
      <Link className="cc-btn cc-btn--secondary" href="/pendientes">Ver lo que falta por subir</Link>
    </StatePanel>
  );
}
