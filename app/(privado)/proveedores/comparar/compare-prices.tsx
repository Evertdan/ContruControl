'use client';
import Link from 'next/link';
import { useState } from 'react';
import { Screen } from '@/components/navigation/screen';
import { Badge } from '@/components/ui/badge';
import { SelectField, TextField } from '@/components/ui/field';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { useMember } from '@/components/navigation/member';
import { useAskedId } from '@/components/use-asked-id';
import { useLoad } from '@/components/use-load';
import { mul } from '@/core/shared/money';
import { numberText } from '@/core/shared/number';
import { permissions } from '@/core/shared/permissions';
import { money } from '../../finanzas/movement-status';
import { History, type Price } from '../producto/[id]/history';
import { lastMove, type Move } from '../product';
import { BySupplier } from './by-supplier';

export type Offer = Move & { product_id: string; supplier_id: string; supplier: string; price_cents: number; over_cheapest_cents: number };
export type Compared = { id: string; name: string; unit: string; offers: Offer[] };

/** Who sells each material cheaper. */
export function ComparePrices() {
  const asked = useAskedId('material');
  const { status, data, reload } = useLoad<{ data: Compared[]; next_cursor: string | null }>('/api/materials?offers=true&limit=100');
  const [chosen, setChosen] = useState<string>();
  const sold = data?.data.filter(({ offers }) => offers.length > 0) ?? [];
  // The first one there is something to choose about.
  const id = chosen ?? (asked || (sold.find(({ offers }) => offers.length > 1) ?? sold[0])?.id);
  return (
    <Screen title="Comparar precios" subtitle="Precios sin flete" back="/proveedores" needs="product.read">
      {status === undefined && <LoadingList label="Cargando los precios" />}
      {status !== undefined && !data && <LoadProblem status={status} title="No pudimos cargar los precios" onRetry={reload} />}
      {data && !id && <Message title="Aún no hay qué comparar" detail="Liga los productos de tus proveedores a un material para ver quién lo vende más barato." />}
      {data && id && (
        <>
          <SelectField label="Material" value={id} onChange={(event) => setChosen(event.target.value)}>
            {!sold.some((one) => one.id === id) && <option value={id}>El que elegiste</option>}
            {sold.map((one) => <option key={one.id} value={one.id}>{one.name}, {one.unit}</option>)}
          </SelectField>
          <Offers key={id} id={id} />
          {sold.length > 1 && <div className="cc-only-desktop"><BySupplier materials={sold} onChoose={setChosen} /></div>}
          {data.next_cursor && <p className="cc-note">Aparecen tus primeros 100 materiales.</p>}
        </>
      )}
    </Screen>
  );
}

function Offers({ id }: { id: string }) {
  const canOrder = Boolean(permissions['order.create'][useMember().organization.role]);
  const { status, data: material, reload } = useLoad<Compared>(`/api/materials/${id}/prices`);
  const [quantity, setQuantity] = useState('');
  if (status === undefined) return <LoadingList label="Comparando" />;
  if (!material) return <LoadProblem status={status} title="No pudimos comparar este material" onRetry={reload} />;
  const { unit, offers: [cheapest, next, ...others] } = material;
  if (!cheapest) return <Message title="Nadie lo vende todavía" detail="Agrégalo en los precios de un proveedor y lígalo a este material." />;
  const amount = numberText(quantity.trim());
  const isAmount = /^\d{1,9}(\.\d{1,4})?$/.test(amount) && Number(amount) > 0;
  return (
    <>
      <ul className="cc-links" aria-label="Quién lo vende, del más barato al más caro">
        {[cheapest, ...(next ? [next] : []), ...others].map((one) => (
          <li key={one.product_id}>
            <Link href={`/proveedores/producto/${one.product_id}`}>
              <span><strong>{one.supplier}</strong><span className="cc-note cc-block">{lastMove(one)}</span>{next && one.over_cheapest_cents === 0 && <Badge tone="success" icon="check">Más barato</Badge>}</span>
              <strong>{money(one.price_cents)}</strong>
            </Link>
          </li>
        ))}
      </ul>
      {next && next.over_cheapest_cents > 0 && (
        <section className="cc-card" aria-label="Lo que ahorras">
          <TextField label="¿Cuánto vas a comprar?" inputMode="decimal" hint={`En ${unit}.`} value={quantity} onChange={(event) => setQuantity(event.target.value)} />
          <p aria-live="polite">La diferencia con el siguiente es de {money(next.over_cheapest_cents)} por {unit}{isAmount && <>: <strong>{money(Number(mul(BigInt(next.over_cheapest_cents), amount)))}</strong> en {amount}</>}. No incluye flete.</p>
        </section>
      )}
      {canOrder && <div className="cc-row"><Link className="cc-btn cc-btn--primary" href={`/pedidos/nuevo?proveedor=${cheapest.supplier_id}&producto=${cheapest.product_id}`}>{next ? 'Pedir al más barato' : 'Hacer pedido'}</Link></div>}
      <CheapestHistory offer={cheapest} />
    </>
  );
}

function CheapestHistory({ offer: { product_id, supplier } }: { offer: Offer }) {
  const prices = useLoad<{ prices: Price[] }>(`/api/products/${product_id}`).data?.prices;
  return prices ? <History title={`Precio en ${supplier}`} prices={prices.slice(0, 5)} /> : null;
}
