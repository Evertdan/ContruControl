import Link from 'next/link';
import { Icon } from '@/components/ui/icon';
import { Thumb } from './photos';
import { detailOf, kinds, type Movement, notesOf, signedQuantity, whereOf } from './stock';

// Without its badge, the title says what kind of movement it was.
const titleOf = (one: Movement) => (one.type === 'transfer' ? `Traslado ${whereOf(one).replace(/^D/, 'd')}` : `${kinds[one.type].label} en ${whereOf(one)}`);

/** What came in, went out or changed place. Inside a material, its name is not repeated. */
export function MovementRows({ rows, label, isOfMaterial = false }: { rows: Movement[]; label: string; /** Otherwise it goes under a heading that says the day. */ isOfMaterial?: boolean }) {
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
    <ul aria-label={label}>
      {rows.map((one) => (
        <li key={one.id} className="cc-moved">
          <Thumb icon="box" />
          <span>
            <strong><Link href={`/inventario/${one.material_id}`}>{one.material}</Link>, {signedQuantity(one)}</strong>
            <span className="cc-note">{whereOf(one)}{one.order_id && <> · <Link href={`/pedidos/${one.order_id}`}>{one.order_folio}</Link></>}{notesOf(one) && ` · ${notesOf(one)}`}</span>
          </span>
          <strong>{kinds[one.type].label}</strong>
        </li>
      ))}
    </ul>
  );
}
