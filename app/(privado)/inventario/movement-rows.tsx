import Link from 'next/link';
import { Badge } from '@/components/ui/badge';
import { Icon } from '@/components/ui/icon';
import { detailOf, kinds, type Movement, notesOf, signedQuantity, whereOf } from './stock';

// Without its badge, the title says what kind of movement it was.
const titleOf = (one: Movement) => (one.type === 'transfer' ? `Traslado ${whereOf(one).replace(/^D/, 'd')}` : `${kinds[one.type].label} en ${whereOf(one)}`);

/** What came in, went out or changed place. Inside a material, its name is not repeated. */
export function MovementRows({ rows, label, isOfMaterial = false, isUnderDay = false }: { rows: Movement[]; label: string; isOfMaterial?: boolean; /** A heading already says the day. */ isUnderDay?: boolean }) {
  if (isOfMaterial) return (
    <ul className="cc-links" aria-label={label}>
      {rows.map((one) => (
        <li key={one.id}>
          <div className="cc-links__still">
            <span className="cc-list__icon cc-tone--neutral"><Icon name={one.type === 'reception' ? 'add' : kinds[one.type].icon} size={24} /></span>
            <span>
              <strong>{titleOf(one)}</strong>
              <span className="cc-note">{detailOf(one)}</span>
              {one.order_id && <Link href={`/pedidos/${one.order_id}`}>{one.order_folio}</Link>}
            </span>
            <strong>{signedQuantity(one)}</strong>
          </div>
        </li>
      ))}
    </ul>
  );
  return (
    <ul className="cc-divided" aria-label={label}>
      {rows.map((one) => (
        <li key={one.id} className="cc-split">
          <div>
            <strong><Link href={`/inventario/${one.material_id}`}>{one.material}</Link></strong>
            <p>{whereOf(one)}</p>
            <p className="cc-note">{isUnderDay ? notesOf(one) : detailOf(one)}</p>
            {one.order_id && <Link href={`/pedidos/${one.order_id}`}>{one.order_folio}</Link>}
          </div>
          <div><strong className="cc-block">{signedQuantity(one)}</strong><Badge {...kinds[one.type]}>{kinds[one.type].label}</Badge></div>
        </li>
      ))}
    </ul>
  );
}
