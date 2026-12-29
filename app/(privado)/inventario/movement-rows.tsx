import Link from 'next/link';
import { Badge } from '@/components/ui/badge';
import { detailOf, kinds, type Movement, notesOf, signedQuantity, whereOf } from './stock';

/** What came in, went out or changed place. Inside a material, its name is not repeated. */
export function MovementRows({ rows, label, isOfMaterial = false, isUnderDay = false }: { rows: Movement[]; label: string; isOfMaterial?: boolean; /** A heading already says the day. */ isUnderDay?: boolean }) {
  return (
    <ul className="cc-divided" aria-label={label}>
      {rows.map((one) => (
        <li key={one.id} className="cc-split">
          <div>
            <strong>{isOfMaterial ? whereOf(one) : <Link href={`/inventario/${one.material_id}`}>{one.material}</Link>}</strong>
            {!isOfMaterial && <p>{whereOf(one)}</p>}
            <p className="cc-note">{isUnderDay ? notesOf(one) : detailOf(one)}</p>
            {one.order_id && <Link href={`/pedidos/${one.order_id}`}>{one.order_folio}</Link>}
          </div>
          <div><strong className="cc-block">{signedQuantity(one)}</strong><Badge {...kinds[one.type]}>{kinds[one.type].label}</Badge></div>
        </li>
      ))}
    </ul>
  );
}
