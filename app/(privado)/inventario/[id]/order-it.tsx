'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useMember } from '@/components/navigation/member';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Sheet } from '@/components/ui/sheet';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { useLoad } from '@/components/use-load';
import { permissions } from '@/core/shared/permissions';
import { money } from '../../finanzas/movement-status';
import type { Stock } from '../stock';

type Offer = { product_id: string; supplier_id: string; supplier: string; price_cents: number; over_cheapest_cents: number };

/** From what is running out to the order that fills it: who sells it, the cheapest first. */
export function OrderIt({ material }: { material: Stock }) {
  const [isOpen, setIsOpen] = useState(false);
  if (!permissions['order.create'][useMember().organization.role]) return null;
  return (
    <>
      <div className="cc-row"><Button variant="secondary" onClick={() => setIsOpen(true)}>Pedir</Button></div>
      {isOpen && <Sheet open title={`Pedir ${material.name}`} onClose={() => setIsOpen(false)}><Offers material={material} /></Sheet>}
    </>
  );
}

function Offers({ material: { id, unit, places } }: { material: Stock }) {
  const { status, data, reload } = useLoad<{ offers: Offer[] }>(`/api/materials/${id}/prices`);
  // It is ordered for the place that is running out, if there is only one.
  const short = places.filter((one) => one.status !== 'enough');
  const place = short.length === 1 ? `&lugar=${short[0]!.location_id}` : '';
  if (status === undefined && !data) return <LoadingList label="Buscando quién lo vende" />;
  if (!data) return <LoadProblem status={status!} title="No pudimos cargar los proveedores" onRetry={reload} />;
  if (data.offers.length === 0) return <Message title="Ningún proveedor lo tiene en su lista" detail="Abre un proveedor y agrega su producto con el precio; elige este material para relacionarlo." />;
  return (
    <ul className="cc-links" aria-label="Quién lo vende">
      {data.offers.map((one) => (
        <li key={one.product_id}>
          <Link href={`/pedidos/nuevo?proveedor=${one.supplier_id}&producto=${one.product_id}${place}`}>
            <span><strong>{one.supplier}</strong>{one.over_cheapest_cents === 0 ? <Badge tone="success" icon="check">El más barato</Badge> : <span className="cc-note cc-block">{money(one.over_cheapest_cents)} más caro</span>}</span>
            <strong>{money(one.price_cents)} por {unit}</strong>
          </Link>
        </li>
      ))}
    </ul>
  );
}
