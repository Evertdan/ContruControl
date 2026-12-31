import { Badge } from '@/components/ui/badge';
import { Icon } from '@/components/ui/icon';
import { DataTable } from '@/components/ui/table';
import { measure } from '@/core/shared/measure';
import { money } from '../../finanzas/movement-status';
import { levels, type PlaceLevel, type Stock } from '../stock';

const kindOf = ({ kind }: PlaceLevel) => (kind === 'project' ? 'Obra' : 'Bodega');

/** Where there is of it: a list on a phone, a table with its total on a desktop. */
export function Places({ material: { places, unit, quantity, value_cents } }: { material: Stock }) {
  const value = value_cents !== undefined && <p className="cc-material__more">Valor al último costo: <strong>{money(value_cents)}</strong></p>;
  const none = <p className="cc-note cc-material__more">No hay en ningún lugar.</p>;
  return (
    <>
      <div className="cc-only-phone">
        <section className="cc-card cc-list" aria-labelledby="places">
          <h2 id="places">Dónde hay</h2>
          {places.length === 0 ? none : (
            <ul className="cc-links" aria-labelledby="places">
              {places.map((one) => (
                <li key={one.location_id}>
                  <div className="cc-links__still">
                    <span className="cc-list__icon cc-tone--neutral"><Icon name={one.kind === 'project' ? 'site' : 'building'} size={24} /></span>
                    <span>
                      <strong>{one.name}</strong>
                      <span className="cc-note">{kindOf(one)}{one.minimum_quantity !== null && ` · mínimo ${one.minimum_quantity}`}</span>
                      {one.status !== 'enough' && <Badge {...levels[one.status]}>{levels[one.status].label}</Badge>}
                    </span>
                    <strong>{measure(one.quantity, unit)}</strong>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {value}
        </section>
      </div>
      <div className="cc-only-desktop">
        <section className="cc-card cc-stock">
          <DataTable
            caption="Existencias" rows={places} rowKey={({ location_id }) => location_id} empty={none}
            columns={[
              { key: 'name', header: 'Ubicación', total: 'Total', cell: ({ name }) => name },
              { key: 'quantity', header: 'Hay', numeric: true, total: measure(quantity, unit), cell: (one) => measure(one.quantity, unit) },
              { key: 'minimum', header: 'Mínimo', numeric: true, cell: ({ minimum_quantity }) => minimum_quantity ?? 'Sin mínimo' },
            ]}
          />
          {value}
        </section>
      </div>
    </>
  );
}
