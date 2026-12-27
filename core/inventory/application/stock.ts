import { z } from 'zod';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { authorize, permissions } from '@/core/shared/permissions';
import { database, type Database } from '@/db/client';
import { listMovements, listStock, movementViews, totalStock, type MaterialStock } from '@/db/stock';
import { withOrganization, type Transaction } from '@/db/tenant';
import { readFields, text } from '@/lib/server/fields';
import { readPage, toPage } from '@/lib/server/page';

const invalid = 'No pudimos leer esta lista. Vuelve a abrirla.';
const uuid = z.uuid().toLowerCase().optional();
const filters = z.object({ q: text(100).default(''), location_id: uuid, material_id: uuid, low: z.stringbool().default(false) });
const movementFilters = z.object({ view: z.enum(movementViews).default('all'), location_id: uuid, material_id: uuid, from: z.iso.date().optional(), to: z.iso.date().optional() });
const reachOf = (person: AuthContext) => (authorize(person, 'inventory.read') === 'organization' ? undefined : person.projectIds);

const shownTo = (person: AuthContext) => <One extends { value_cents: number }>({ value_cents, ...one }: One) => ({ ...one, ...(permissions['project.read_costs'][person.role] && { value_cents }) });

/** How a material is now, for this person. */
export async function stockOf(tx: Transaction, person: AuthContext, material_id: string) {
  const [one] = await listStock(tx, { limit: 1 }, { q: '', low: false, material_id, projectIds: reachOf(person) });
  return one && shownTo(person)<MaterialStock>(one);
}

/** What there is of each material, by place, as the movements say. What it is worth is only for who sees costs. */
export async function getStock(person: AuthContext, query: URLSearchParams, db: Database = database()) {
  const projectIds = reachOf(person);
  const page = readPage(query);
  const filter = { ...readFields(filters, Object.fromEntries(query), invalid), projectIds };
  const shown = shownTo(person);
  return withOrganization(db, person.organizationId, async (tx) => {
    const { data, next_cursor } = toPage(await listStock(tx, page, filter), page, ({ name }) => name);
    return { data: data.map(shown), next_cursor, places: (await totalStock(tx, { projectIds })).map(shown) };
  });
}

/** Everything that came in, went out or changed place. */
export async function getMovements(person: AuthContext, query: URLSearchParams, db: Database = database()) {
  const projectIds = reachOf(person);
  const page = readPage(query);
  const filter = { ...readFields(movementFilters, Object.fromEntries(query), invalid), projectIds };
  const { data, next_cursor } = toPage(await withOrganization(db, person.organizationId, (tx) => listMovements(tx, page, filter)), page, ({ place }) => place);
  return { data: data.map(({ place, ...one }) => one), next_cursor };
}
