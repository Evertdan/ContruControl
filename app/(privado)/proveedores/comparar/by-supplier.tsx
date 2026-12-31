import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DataTable } from '@/components/ui/table';
import { money } from '../../finanzas/movement-status';
import type { Compared, Offer } from './compare-prices';

/** More columns than these cannot be read. */
const shown = 4;

type Props = { materials: Compared[]; /** Those the search leaves, of all that choose the columns. */ found: Compared[]; chosen: string; onChoose: (id: string) => void };

/** Every material against the suppliers that sell the most of them. */
export function BySupplier({ materials, found, chosen, onChoose }: Props) {
  const sells = new Map<string, { name: string; count: number }>();
  for (const { supplier_id, supplier } of materials.flatMap(({ offers }) => offers)) sells.set(supplier_id, { name: supplier, count: (sells.get(supplier_id)?.count ?? 0) + 1 });
  const suppliers = [...sells].sort(([, a], [, b]) => b.count - a.count || a.name.localeCompare(b.name, 'es-MX')).slice(0, shown);
  const priceIn = (supplierId: string, { offers }: Compared) => {
    // They come from the cheapest: the first one is the best of a supplier that sells it twice.
    const offer: Offer | undefined = offers.find(({ supplier_id }) => supplier_id === supplierId);
    if (!offer) return 'No vende';
    if (offers.length === 1 || offer.over_cheapest_cents > 0) return money(offer.price_cents);
    return <><strong>{money(offer.price_cents)}</strong> <Badge tone="success" icon="check">Mejor</Badge></>;
  };
  return (
    <section className="cc-card cc-compare__table">
      <DataTable
        caption="Por proveedor" rows={found} rowKey={({ id }) => id} empty={null}
        columns={[
          { key: 'name', header: 'Material', cell: ({ id, name, unit }) => <Button variant="tertiary" aria-current={id === chosen || undefined} onClick={() => onChoose(id)}>{name}, {unit}</Button> },
          ...suppliers.map(([id, { name }]) => ({ key: id, header: name, cell: (one: Compared) => priceIn(id, one) })),
        ]}
      />
      {sells.size > shown && <p className="cc-note">Aparecen los {shown} proveedores que más materiales te venden. Elige un material para verlos todos.</p>}
    </section>
  );
}
