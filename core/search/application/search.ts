import { z } from 'zod';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { permissions, type Action } from '@/core/shared/permissions';
import { database, type Database } from '@/db/client';
import { listClients } from '@/db/clients';
import { listEstimates } from '@/db/estimates';
import { listOrders } from '@/db/orders';
import { progressOf } from '@/db/progress';
import { listProjects } from '@/db/projects';
import { listQuotes } from '@/db/quotes';
import { findSuppliers } from '@/db/suppliers';
import { withOrganization } from '@/db/tenant';
import { readFields } from '@/lib/server/fields';

const asked = z.object({ q: z.string().refine((text) => !text.includes('\0'), 'Revisa lo que escribiste.').trim().min(2, 'Escribe al menos 2 letras o números.').max(100, 'Escribe hasta 100 letras.') });
const page = { after: undefined, limit: 5 };
type Found<T> = { data: T[]; has_more: boolean };

/** The first of each kind that match. A kind that the role cannot see comes empty, as if there were none. */
export async function searchAll(person: AuthContext, query: URLSearchParams, db: Database = database()) {
  const { q: search } = readFields(asked, Object.fromEntries(query), 'Revisa lo que buscas.');
  const can = (action: Action) => permissions[action][person.role];
  const group = async <Row, T>(isAllowed: unknown, find: () => Promise<Row[]>, show: (row: Row) => T): Promise<Found<T>> => {
    const rows = isAllowed ? await find() : [];
    return { data: rows.slice(0, page.limit).map(show), has_more: rows.length > page.limit };
  };
  const projectIds = can('project.read') === 'organization' ? undefined : person.projectIds;
  // Whoever does not see the costs of a project does not see what its estimates add up to.
  const seesMoney = can('project.read_costs');
  // One after the other: they share the connection of the transaction.
  return withOrganization(db, person.organizationId, async (tx) => ({
    projects: await group(can('project.read'), async () => {
      const rows = await listProjects(tx, page, { projectIds, search, status: 'all', order: 'recent' });
      const progress = seesMoney ? await progressOf(tx, rows.map(({ id }) => id)) : undefined;
      return rows.map(({ id, name, client_name, status }) => ({ id, name, client_name, status, ...(progress && { physical_progress: progress.get(id)!.physical_progress }) }));
    }, (one) => one),
    clients: await group(can('client.read'), () => listClients(tx, page, { search, archived: false, balance: 'all', projects: 'all', order: 'name' }), ({ id, name, phone }) => ({ id, name, phone })),
    quotes: await group(can('quote.read'), () => listQuotes(tx, page, 'all', search), ({ id, folio, project_name, client_name, status, total_cents }) => ({ id, folio, project_name, client_name, status, total_cents })),
    suppliers: await group(can('supplier.read'), () => findSuppliers(tx, search, page.limit), (one) => one),
    estimates: await group(can('estimate.read'), () => listEstimates(tx, page, { projectIds, status: 'all', q: search }), ({ id, folio, project_name, status, is_overdue, total_cents }) => ({ id, folio, project_name, status, is_overdue, ...(seesMoney && { total_cents }) })),
    orders: await group(can('order.read'), () => listOrders(tx, page, { projectIds, status: 'all', q: search }), ({ id, folio, supplier, place_name, status, total_cents }) => ({ id, folio, supplier, place_name, status, total_cents })),
  }));
}
