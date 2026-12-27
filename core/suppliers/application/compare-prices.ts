import type { AuthContext } from '@/core/access/application/get-auth-context';
import { authorize } from '@/core/shared/permissions';
import { database, type Database } from '@/db/client';
import { materials } from '@/db/materials';
import { offersOf } from '@/db/products';
import { findRecord } from '@/db/records';
import { withOrganization } from '@/db/tenant';

/** Who sells a material, from the cheapest. The prices do not include the freight. */
export async function comparePrices(person: AuthContext, id: string, db: Database = database()) {
  authorize(person, 'product.read');
  return withOrganization(db, person.organizationId, async (tx) => {
    const { id: materialId, name, unit } = await findRecord(tx, materials, id);
    return { id: materialId, name, unit, offers: await offersOf(tx, [materialId]) };
  });
}
