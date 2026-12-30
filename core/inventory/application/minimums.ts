import { z } from 'zod';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { AppError } from '@/core/shared/errors';
import { measure } from '@/core/shared/measure';
import { authorize } from '@/core/shared/permissions';
import { recordChange } from '@/db/activity';
import { database, type Database } from '@/db/client';
import { findMinimum, materials, removeMinimum, setMinimum } from '@/db/materials';
import { findRecord } from '@/db/records';
import { withOrganization } from '@/db/tenant';
import { decimal, readFields } from '@/lib/server/fields';
import { reachPlace } from './places';
import { stockOf } from './stock';

const invalid = 'Revisa el mínimo.';
const fields = z.strictObject({ location_id: z.uuid('Elige una bodega u obra.').toLowerCase(), minimum_quantity: decimal(4, 'Escribe una cantidad de cero o más.').nullable() });

/** Says from how much on it is time to order a material for a place. Without a quantity, that place stops warning. */
export async function setMaterialMinimum(person: AuthContext, id: string, input: unknown, db: Database = database()) {
  authorize(person, 'inventory.adjust');
  const { location_id, minimum_quantity } = readFields(fields, input, invalid);
  const { organizationId, userId } = person;
  return withOrganization(db, organizationId, async (tx) => {
    const place = await reachPlace(tx, person, 'inventory.adjust', location_id);
    const { name, unit, archived_at, ...material } = await findRecord(tx, materials, id, true);
    if (archived_at && minimum_quantity !== null) throw new AppError('INVALID_TRANSITION', 'Este material está archivado. Restáuralo para ponerle un mínimo.');
    if ((await findMinimum(tx, material.id, place.id)) !== minimum_quantity) {
      if (minimum_quantity === null) await removeMinimum(tx, material.id, place.id);
      else await setMinimum(tx, person, material.id, place.id, minimum_quantity);
      const summary = minimum_quantity === null ? `Quitó el mínimo de ${name} en ${place.name}.` : `Puso el mínimo de ${name} en ${place.name}: ${measure(minimum_quantity, unit)}.`;
      await recordChange(tx, { organizationId, userId, projectId: place.project_id ?? undefined, action: 'inventory.adjust', entityType: 'material', entityId: material.id, summary });
    }
    return { id: material.id, location_id: place.id, minimum_quantity, stock: await stockOf(tx, person, material.id) };
  });
}
