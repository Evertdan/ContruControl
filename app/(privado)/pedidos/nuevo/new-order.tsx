'use client';
import { useEffect, useState } from 'react';
import { Screen } from '@/components/navigation/screen';
import { useOffline, useRecords } from '@/components/offline/sync';
import { LoadingList, Message } from '@/components/ui/states';
import { useAskedId } from '@/components/use-asked-id';
import { readOrder } from '@/lib/offline/orders';
import type { OrderStatus } from '../order-status';
import { OrderForm, type Place, type Product, type Supplier } from './order-form';
import { Saved } from './saved';

type Found = NonNullable<Awaited<ReturnType<typeof readOrder>>>;

/** A new one, or a draft that was started before with `id`. It opens and saves the same with and without a signal. */
export function NewOrder() {
  const asked = useAskedId();
  const { store, state, isUnavailable } = useOffline();
  const [suppliers, products, places] = [useRecords<Supplier>('supplier'), useRecords<Product>('product'), useRecords<Place>('place')];
  const known = useRecords<{ id: string; status: OrderStatus }>('purchase_order')?.find(({ id }) => id === asked);
  const [found, setFound] = useState<{ id: string; one?: Found }>();
  const [saved, setSaved] = useState<{ operation: string; id: string; isToSend: boolean }>();
  useEffect(() => {
    if (store && asked) readOrder(store, asked).then((one) => setFound({ id: asked, one }), () => setFound({ id: asked }));
  }, [store, state, asked]);
  const draft = found?.id === asked ? found?.one : undefined;
  const isReady = store && suppliers && products && places && asked !== undefined && (!asked || found?.id === asked) && (places.length > 0 || (state !== undefined && state !== 'syncing'));
  return (
    <Screen title={asked ? 'Editar pedido' : 'Nuevo pedido'} back="/pedidos" needs="order.create">
      {isUnavailable ? <Message error title="Este navegador no puede guardar tus capturas" detail="Actualízalo, o sal del modo privado, e intenta de nuevo." />
        : saved ? <Saved key={saved.operation} {...saved} />
        : !isReady ? <LoadingList label="Preparando el pedido" />
        : asked && !draft ? <Message title="No encontramos este borrador" detail="Ábrelo desde la lista de pedidos cuando tengas señal." />
        : draft?.state === 'conflict' ? <Message title="Alguien más cambió este pedido" detail="Se quedó lo que guardó la otra persona. Lo tuyo sigue en «Por subir»." />
        : known && known.status !== 'draft' ? <Message title="Este pedido ya no es un borrador" detail="Para cambiarlo, ábrelo y elige Editar." />
        : suppliers.every(({ archived_at }) => archived_at) ? <Message title="Aún no tienes proveedores" detail="Registra uno con sus precios para pedirle material." />
        : <OrderForm key={asked} draft={draft?.draft} suppliers={suppliers} products={products} places={places} onSaved={setSaved} />}
    </Screen>
  );
}
