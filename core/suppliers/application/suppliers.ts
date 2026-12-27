import { z } from 'zod';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { parsePhone } from '@/core/shared/contact';
import { authorize, permissions, type Action } from '@/core/shared/permissions';
import { database, type Database } from '@/db/client';
import { archiveRecord, createRecord, editRecord, findRecord } from '@/db/records';
import { listSuppliers, moneyOfSupplier, ordersOfSupplier, supplierCategories, suppliers, supplierTotals, type Supplier } from '@/db/suppliers';
import { withOrganization } from '@/db/tenant';
import { optional, parsed, readFields, requiredText, text } from '@/lib/server/fields';
import { readPage, toPage } from '@/lib/server/page';
import { priceRequest } from '../domain/price-request';

const invalid = 'Revisa los datos del proveedor.';
const unreadable = 'No pudimos leer esta lista. Vuelve a abrirla.';
/** The same word twice, with or without capitals, is one. */
const categories = z.array(text(50), 'Escribe qué vende.').max(20, 'Escribe hasta 20.').transform((all) => [...new Map(all.filter(Boolean).map((one) => [one.toLocaleLowerCase('es-MX'), one])).values()]);
const fields = {
  name: requiredText(200), contact_name: requiredText(200), phone: parsed(parsePhone, 'Escribe los 10 dígitos del teléfono.'),
  email: optional(z.string().trim().toLowerCase().pipe(z.email('Revisa el correo.'))), address: optional(text(300)), city: optional(text(100)),
  categories, credit_days: z.int('Escribe los días de crédito, o 0 si pagas de contado.').min(0, 'Escribe 0 o más.').max(365, 'Hasta 365 días.'), notes: optional(text(500)),
};
const empty = { email: null, address: null, city: null, categories: [], credit_days: 0, notes: null };
const newSupplier = z.preprocess((input) => (typeof input === 'object' ? { ...empty, ...input } : input), z.strictObject({ id: z.uuid().toLowerCase(), ...fields }));
/** Every field is required, so what is not sent is never erased. */
const changes = z.strictObject({ version: z.int().positive(), ...fields });
const filters = z.object({
  archived: z.stringbool(unreadable).default(false), q: text(100).default(''), category: text(50).optional(),
  balance: z.enum(['all', 'owed'], unreadable).default('all'), order: z.enum(['name', 'balance'], unreadable).default('name'),
});

/** The projects that count for this person: all, some, or `null` without the permission. */
const reachOf = (person: AuthContext, action: Action) => {
  const scope = permissions[action][person.role];
  return scope ? { projectIds: scope === 'organization' ? undefined : person.projectIds } : null;
};

export async function createSupplier(person: AuthContext, input: unknown, db: Database = database()) {
  authorize(person, 'supplier.create');
  const { id, ...asked } = readFields(newSupplier, input, invalid);
  return withOrganization(db, person.organizationId, (tx) => createRecord(tx, suppliers, person, id, asked, `Registró al proveedor ${asked.name}.`));
}

/** The directory. Who does not see costs gets it without money, and cannot sort or filter by it either. */
export async function getSuppliers(person: AuthContext, query: URLSearchParams, db: Database = database()) {
  authorize(person, 'supplier.read');
  const page = readPage(query);
  const { q: search, ...asked } = readFields(filters, Object.fromEntries(query), unreadable);
  if (asked.balance !== 'all' || asked.order === 'balance') authorize(person, 'project.read_costs');
  const filter = { ...asked, search, money: reachOf(person, 'project.read_costs') };
  return withOrganization(db, person.organizationId, async (tx) => {
    const { data, next_cursor } = toPage(await listSuppliers(tx, page, filter), page, ({ place }) => place);
    return { data: data.map(({ place, ...supplier }) => supplier), next_cursor, totals: await supplierTotals(tx, filter), categories: await supplierCategories(tx) };
  });
}

/** With what was bought and is owed, the latest orders, and the message to ask for prices. */
export async function getSupplier(person: AuthContext, id: string, db: Database = database()) {
  authorize(person, 'supplier.read');
  const [money, orders] = [reachOf(person, 'project.read_costs'), reachOf(person, 'order.read')];
  return withOrganization(db, person.organizationId, async (tx) => {
    const supplier = await findRecord(tx, suppliers, id);
    return { ...supplier, ...(money && { money: await moneyOfSupplier(tx, supplier.id, money.projectIds) }), ...(orders && { orders: await ordersOfSupplier(tx, supplier.id, orders.projectIds, 20) }), price_request: priceRequest(supplier) };
  });
}

export async function editSupplier(person: AuthContext, id: string, input: unknown, db: Database = database()): Promise<Supplier> {
  authorize(person, 'supplier.update');
  const { version, ...asked } = readFields(changes, input, invalid);
  return withOrganization(db, person.organizationId, (tx) => editRecord(tx, suppliers, person, id, version, asked, `Editó al proveedor ${asked.name}.`));
}

/** An archived one stays in its orders and accounts. */
export async function archiveSupplier(person: AuthContext, id: string, archived: boolean, db: Database = database()): Promise<Supplier> {
  authorize(person, 'supplier.archive');
  return withOrganization(db, person.organizationId, (tx) => archiveRecord(tx, suppliers, person, id, archived, ({ name }) => `al proveedor ${name}`));
}
