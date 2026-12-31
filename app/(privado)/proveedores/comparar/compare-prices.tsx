'use client';
import Link from 'next/link';
import { useState, useSyncExternalStore } from 'react';
import { Screen } from '@/components/navigation/screen';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { SelectField, TextField } from '@/components/ui/field';
import { Icon } from '@/components/ui/icon';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { useMember } from '@/components/navigation/member';
import { momentName } from '@/components/offline/describe';
import { useAskedId } from '@/components/use-asked-id';
import { useLoad } from '@/components/use-load';
import { mul } from '@/core/shared/money';
import { numberText } from '@/core/shared/number';
import { permissions } from '@/core/shared/permissions';
import { plain } from '@/core/shared/text';
import { money } from '../../finanzas/movement-status';
import type { Price } from '../producto/[id]/history';
import { lastMove, moved, type Move } from '../product';
import { BySupplier } from './by-supplier';

export type Offer = Move & { product_id: string; supplier_id: string; supplier: string; price_cents: number; over_cheapest_cents: number };
export type Compared = { id: string; name: string; unit: string; offers: Offer[] };

const wide = '(min-width: 1024px)';
const onWidth = (change: () => void) => {
  const query = window.matchMedia(wide);
  query.addEventListener('change', change);
  return () => query.removeEventListener('change', change);
};
const orderFrom = ({ supplier_id, product_id }: Offer) => `/pedidos/nuevo?proveedor=${supplier_id}&producto=${product_id}`;

/** Who sells each material cheaper. */
export function ComparePrices() {
  const asked = useAskedId('material');
  const { status, data, reload } = useLoad<{ data: Compared[]; next_cursor: string | null }>('/api/materials?offers=true&limit=100');
  const [chosen, setChosen] = useState<string>();
  const [search, setSearch] = useState('');
  const isDesktop = useSyncExternalStore(onWidth, () => window.matchMedia(wide).matches, () => false);
  const canOrder = Boolean(permissions['order.create'][useMember().organization.role]);
  const sold = data?.data.filter(({ offers }) => offers.length > 0) ?? [];
  // The first one there is something to choose about.
  const id = chosen ?? (asked || (sold.find(({ offers }) => offers.length > 1) ?? sold[0])?.id);
  const one = sold.find((each) => each.id === id);
  const cheapest = canOrder ? one?.offers[0] : undefined;
  const found = sold.filter(({ name }) => plain(name).includes(plain(search.trim())));
  const hasTable = sold.length > 1;
  return (
    <Screen
      title="Comparar precios" subtitle={(!isDesktop && one?.name) || 'Precios sin flete'} back="/proveedores" needs="product.read"
      footer={cheapest && <div className="cc-row"><Link className="cc-btn cc-btn--primary" href={orderFrom(cheapest)}>{one!.offers.length > 1 ? 'Pedir al más barato' : 'Hacer pedido'}</Link></div>}
      action={cheapest && <Link className="cc-btn cc-btn--primary" href={orderFrom(cheapest)}><Icon name="add" />Hacer pedido</Link>}
    >
      {status === undefined && <LoadingList label="Cargando los precios" />}
      {status !== undefined && !data && <LoadProblem status={status} title="No pudimos cargar los precios" onRetry={reload} />}
      {data && !id && <Message title="Aún no hay qué comparar" detail="Liga los productos de tus proveedores a un material para ver quién lo vende más barato." />}
      {data && id && (
        <>
          <div className={hasTable ? 'cc-only-phone' : undefined}>
            <SelectField label="Material" value={id} onChange={(event) => setChosen(event.target.value)}>
              {!one && <option value={id}>El que elegiste</option>}
              {sold.map((each) => <option key={each.id} value={each.id}>{each.name}, {each.unit}</option>)}
            </SelectField>
          </div>
          {hasTable && (
            <div className="cc-only-desktop">
              <div className="cc-compare__search"><TextField label="Buscar material" type="search" placeholder="Buscar material" value={search} onChange={(event) => setSearch(event.target.value)} /></div>
              {found.length > 0 ? <BySupplier materials={sold} found={found} chosen={id} onChoose={setChosen} /> : <Message title="Ningún material coincide" detail="Prueba con otro nombre." />}
            </div>
          )}
          <Offers key={id} id={id} isNamed={hasTable} canOrder={canOrder && !one} />
          {data.next_cursor && <p className="cc-note">Aparecen tus primeros 100 materiales.</p>}
        </>
      )}
    </Screen>
  );
}

/** `canOrder` puts the button here: only for a material outside the list, which the frame cannot offer. */
function Offers({ id, isNamed, canOrder }: { id: string; isNamed: boolean; canOrder: boolean }) {
  const { status, data: material, reload } = useLoad<Compared>(`/api/materials/${id}/prices`);
  const [quantity, setQuantity] = useState('');
  if (status === undefined) return <LoadingList label="Comparando" />;
  if (!material) return <LoadProblem status={status} title="No pudimos comparar este material" onRetry={reload} />;
  const { name, unit, offers: [cheapest, next, ...others] } = material;
  if (!cheapest) return <Message title="Nadie lo vende todavía" detail="Agrégalo en los precios de un proveedor y lígalo a este material." />;
  const amount = numberText(quantity.trim());
  const isAmount = /^\d{1,9}(\.\d{1,4})?$/.test(amount) && Number(amount) > 0;
  return (
    <>
      {isNamed && <div className="cc-only-desktop"><h2>{name}, {unit}</h2></div>}
      <ul className="cc-links cc-compare" aria-label="Quién lo vende, del más barato al más caro">
        {[cheapest, ...(next ? [next] : []), ...others].map((one) => (
          <li key={one.product_id}>
            <Link href={`/proveedores/producto/${one.product_id}`} data-best={(next && one.over_cheapest_cents === 0) || undefined}>
              <Icon name={next && one.over_cheapest_cents === 0 ? 'check' : 'truck'} size={24} />
              <span><strong>{one.supplier}</strong><span className="cc-note cc-block">{lastMove(one)}</span>{next && one.over_cheapest_cents === 0 && <Badge tone="success" icon="check">Más barato</Badge>}</span>
              <strong>{money(one.price_cents)}</strong>
            </Link>
          </li>
        ))}
      </ul>
      {next && next.over_cheapest_cents > 0 ? (
        <section className="cc-section cc-compare__save" aria-label="Lo que ahorras">
          <Alert tone="info">La diferencia con el siguiente es de {money(next.over_cheapest_cents)} por {unit}{isAmount && <>: <strong>{money(Number(mul(BigInt(next.over_cheapest_cents), amount)))}</strong> en {amount}</>}. No incluye flete.</Alert>
          <TextField label="¿Cuánto vas a comprar?" inputMode="decimal" hint={`En ${unit}.`} value={quantity} onChange={(event) => setQuantity(event.target.value)} />
        </section>
      ) : <div className="cc-only-phone"><p className="cc-note">Precios sin flete.</p></div>}
      {canOrder && <div className="cc-row"><Link className="cc-btn cc-btn--primary" href={orderFrom(cheapest)}>{next ? 'Pedir al más barato' : 'Hacer pedido'}</Link></div>}
      <CheapestHistory offer={cheapest} />
    </>
  );
}

function CheapestHistory({ offer: { product_id, supplier } }: { offer: Offer }) {
  const prices = useLoad<{ prices: Price[] }>(`/api/products/${product_id}`).data?.prices;
  const [now] = useState(() => new Date());
  if (!prices) return null;
  const latest = prices.slice(0, 5);
  const highest = Math.max(...latest.map((one) => one.price_cents));
  return (
    <section className="cc-card cc-section" aria-labelledby="history">
      <h2 id="history">Precio en {supplier}</h2>
      <ul className="cc-compare__history">
        {latest.map((one) => (
          <li key={one.id}>
            <p><span>{momentName(one.recorded_at, now)}</span><strong>{money(one.price_cents)}</strong></p>
            {/* The price is written above: the bar adds nothing for who cannot see it. */}
            <div className="cc-progress" aria-hidden="true"><progress max={highest} value={one.price_cents} /></div>
            <p className="cc-note">{moved(one.change_cents)} · {one.author ?? 'Alguien que ya no está'}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}
