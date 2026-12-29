import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DataTable } from '@/components/ui/table';
import { money } from '../../finanzas/movement-status';
import type { Compared, Offer } from './compare-prices';

/** More columns than these cannot be read. */
const shown = 4;

/** Every material against the suppliers that sell the most of them. */
export function BySupplier({ materials, onChoose }: { materials: Compared[]; onChoose: (id: string) => void }) {
  const sells = new Map<string, { name: string; count: number }>();
  for (const { supplier_id, supplier } of materials.flatMap(({ offers }) => offers)) sells.set(supplier_id, { name: supplier, count: (sells.get(supplier_id)?.count ?? 0) + 1 });
  const suppliers = [...sells].sort(([, a], [, b]) => b.count - a.count || a.name.localeCompare(b.name, 'es-MX')).slice(0, shown);
  const priceIn = (supplierId: string, { offers }: Compared) => {
    // They come from the cheapest: the first one is the best of a supplier that sells it twice.
    const offer: Offer | undefined = offers.find(({ supplier_id }) => supplier_id === supplierId);
    if (!offer) return 'No vende';
    return <>{money(offer.price_cents)}{offers.length > 1 && offer.over_cheapest_cents === 0 && <> <Badge tone="success" icon="check">Mejor</Badge></>}</>;
  };
  return (
    <section className="cc-card">
      <DataTable
        caption="Por proveedor" rows={materials} rowKey={({ id }) => id} empty={null}
        columns={[
          { key: 'name', header: 'Material', cell: ({ id, name, unit }) => <Button variant="tertiary" onClick={() => onChoose(id)}>{name}, {unit}</Button> },
          ...suppliers.map(([id, { name }]) => ({ key: id, header: name, numeric: true, cell: (one: Compared) => priceIn(id, one) })),
        ]}
      />
      {sells.size > shown && <p className="cc-note">Aparecen los {shown} proveedores que más materiales te venden. Elige un material para verlos todos.</p>}
    </section>
  );
}
