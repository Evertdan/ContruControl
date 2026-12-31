import { z } from 'zod';
import { reachPlace } from '@/core/inventory/application/places';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { AppError } from '@/core/shared/errors';
import { mul } from '@/core/shared/money';
import { authorize, authorizeProject, permissions, reaches, type Action } from '@/core/shared/permissions';
import { categories } from '@/db/budget';
import { database, type Database } from '@/db/client';
import { committedOf, countOrders, lastShared, listOrders, orderDetails, orderGroups, orderItems, orders, replaceOrderItems, versionLeftByPhone, type Order, type OrderFilter, type OrderItem } from '@/db/orders';
import { findOrganization } from '@/db/organizations';
import { products } from '@/db/products';
import { findProject } from '@/db/projects';
import { createRecord, editRecord, findRecord, findRecords, type Lines } from '@/db/records';
import { suppliers } from '@/db/suppliers';
import { withOrganization, type Transaction } from '@/db/tenant';
import { decimal, optional, readFields, text } from '@/lib/server/fields';
import { readPage, toPage } from '@/lib/server/page';

const invalid = 'Revisa los datos del pedido.';
const uuid = z.uuid().toLowerCase();
const price = z.int('Escribe el precio.').min(0, 'Escribe un precio de cero o más.').max(100_000_000_00, 'Revisa el precio: es demasiado grande.');
const item = z.strictObject({ id: uuid, product_id: uuid, budget_category_id: uuid.nullable().default(null), quantity: decimal(4, 'Escribe una cantidad.').refine((value) => value !== '0', 'Escribe una cantidad mayor que cero.'), unit_price_cents: price.optional() });
const fields = {
  supplier_id: uuid, location_id: uuid, required_date: z.iso.date('Elige una fecha.').nullable(), notes: optional(text(500)),
  items: z.array(item).max(200, 'Máximo 200 materiales.').refine((items) => new Set(items.map(({ id }) => id)).size === items.length, 'Un renglón está repetido.'),
};
export const newOrder = z.strictObject({ id: uuid, ...fields, required_date: fields.required_date.default(null), notes: fields.notes.default(null) });
const changes = z.strictObject({ version: z.int().positive(), ...fields });
const unreadable = 'No pudimos leer esta lista. Vuelve a abrirla.';
const filters = z.object({ status: z.enum(Object.keys(orderGroups) as [OrderFilter['status']], unreadable).default('all'), q: text(100).default(''), project_id: uuid.optional(), supplier_id: uuid.optional() });
type Draft = Omit<z.infer<typeof changes>, 'version'>;
type SavedOrder = Order & { archived_at: null };

/** Like `reaches`, but the order of a warehouse is of everybody who has the permission. */
export const reachesOrder = (person: AuthContext, action: Action, { project_id, created_by }: Order) =>
  project_id ? reaches(person, action, { projectId: project_id, createdBy: created_by }) : authorize(person, action) !== 'own' || created_by === person.userId;

/** One that this person cannot see is the same as one that does not exist. */
export async function findOrder(tx: Transaction, person: AuthContext, id: string, lock = false): Promise<SavedOrder> {
  const order = (await findRecord(tx, orders, id, lock)) as unknown as SavedOrder;
  if (!reachesOrder(person, 'order.read', order)) throw new AppError('NOT_FOUND', orders.messages.missing);
  return order;
}

export async function complete(tx: Transaction, order: Order) {
  return { ...order, ...(await orderDetails(tx, order.id)), shared: await lastShared(tx, order.id), items: await orderItems(tx, order.id) };
}

/** Everything a line says. A new one takes it from the catalog; one that was already there keeps its name, its unit and its price. The person can write another price. */
async function settle(tx: Transaction, { supplier_id, items }: Draft, projectId: string | null, taxRate: string, before: OrderItem[] = []) {
  const wrong: Record<string, string> = {};
  const sold = new Map((await findRecords(tx, products, [...new Set(items.map(({ product_id }) => product_id))])).map((product) => [product.id, product]));
  const parts = new Set(((await findRecords(tx, categories, [...new Set(items.flatMap(({ budget_category_id }) => budget_category_id ?? []))])) as { id: string; project_id: string }[]).filter((one) => one.project_id === projectId).map(({ id }) => id));
  const lines = items.flatMap(({ unit_price_cents, ...line }, index): OrderItem[] => {
    const product = sold.get(line.product_id);
    if (projectId ? !line.budget_category_id || !parts.has(line.budget_category_id) : line.budget_category_id) wrong[`items.${index}.budget_category_id`] = projectId ? 'Elige una partida de esta obra.' : 'Un pedido para bodega no lleva partida.';
    if (product?.supplier_id !== supplier_id || (product.archived_at && !before.some(({ product_id }) => product_id === line.product_id))) {
      wrong[`items.${index}.product_id`] = 'Elige un material de este proveedor.';
      return [];
    }
    const kept = before.find(({ id, product_id }) => id === line.id && product_id === line.product_id);
    const cents = unit_price_cents ?? kept?.unit_price_cents ?? product.current_price_cents;
    return [{ ...line, product_name: kept?.product_name ?? product.name, unit: kept?.unit ?? product.unit, unit_price_cents: cents, total_cents: Number(mul(BigInt(cents), line.quantity)) }];
  });
  if (Object.keys(wrong).length > 0) throw new AppError('VALIDATION_FAILED', invalid, wrong);
  const subtotal = lines.reduce((sum, { total_cents }) => sum + BigInt(total_cents), 0n);
  const tax = mul(subtotal, taxRate);
  if (subtotal + tax > BigInt(Number.MAX_SAFE_INTEGER)) throw new AppError('VALIDATION_FAILED', invalid, { items: 'El importe es demasiado grande. Revisa cantidades y precios.' });
  return { lines, amounts: { tax_rate: taxRate, subtotal_cents: Number(subtotal), tax_cents: Number(tax), total_cents: Number(subtotal + tax) } };
}

const textOf = (items: OrderItem[]) => JSON.stringify(items.map((one) => [one.id, one.product_id, one.budget_category_id, one.product_name, one.unit, one.quantity, one.unit_price_cents]));
const linesOf = (tx: Transaction, person: AuthContext, orderId: string, items: OrderItem[]): Lines => ({
  value: textOf(items),
  read: async () => textOf(await orderItems(tx, orderId)),
  attach: (order) => complete(tx, order as SavedOrder),
  save: () => replaceOrderItems(tx, person, orderId, items),
});

/** Where it goes says of which project it is. Nobody orders for a project that is stopped. */
export async function destination(tx: Transaction, person: AuthContext, locationId: string, supplierId: string) {
  const { project_id: projectId, name } = await reachPlace(tx, person, 'order.create', locationId);
  if (projectId && (await findProject(tx, projectId, true)).status !== 'active') throw new AppError('INVALID_TRANSITION', 'Esta obra está detenida. No se puede pedir material.');
  const supplier = await findRecord(tx, suppliers, supplierId);
  if (supplier.archived_at) throw new AppError('INVALID_TRANSITION', 'Ese proveedor está archivado. Elige otro.');
  return { projectId, summary: `un pedido a ${supplier.name} para ${name}`, author: { organizationId: person.organizationId, userId: person.userId, ...(projectId && { projectId }) } };
}

/** Whether the saved order says what was asked. A price that was left to the catalog is the one that was found then. */
async function isSame(tx: Transaction, person: AuthContext, saved: SavedOrder, { items, ...asked }: Draft) {
  const lines = await orderItems(tx, saved.id);
  return saved.created_by === person.userId && (['supplier_id', 'location_id', 'required_date', 'notes'] as const).every((name) => saved[name] === asked[name]) && lines.length === items.length
    && items.every((one, index) => { const line = lines[index]!; return (['id', 'product_id', 'budget_category_id', 'quantity'] as const).every((name) => line[name] === one[name]) && (one.unit_price_cents ?? line.unit_price_cents) === line.unit_price_cents; });
}

/** Saves the order as a draft. */
export async function createOrder(person: AuthContext, input: unknown, db: Database = database()) {
  authorize(person, 'order.create');
  const { id, ...asked } = readFields(newOrder, input, invalid);
  return withOrganization(db, person.organizationId, async (tx) => {
    const [before] = (await findRecords(tx, orders, [id])) as unknown as SavedOrder[];
    if (before) {
      if (!(await isSame(tx, person, before, asked))) throw new AppError('IDEMPOTENCY_CONFLICT', orders.messages.duplicate);
      return { record: await complete(tx, before), created: false };
    }
    const { projectId, summary, author } = await destination(tx, person, asked.location_id, asked.supplier_id);
    const { lines, amounts } = await settle(tx, asked, projectId, (await findOrganization(tx, person.organizationId)).tax_rate);
    const { items: _, ...rest } = asked;
    const { record, created } = await createRecord(tx, orders, author, id, { ...rest, project_id: projectId, ...amounts }, `Creó ${summary}.`, linesOf(tx, person, id, lines));
    return { record: await complete(tx, record as unknown as SavedOrder), created };
  });
}

export async function getOrder(person: AuthContext, id: string, db: Database = database()) {
  authorize(person, 'order.read');
  return withOrganization(db, person.organizationId, async (tx) => {
    const order = await complete(tx, await findOrder(tx, person, id));
    // A cost: only for whoever cancels an authorized order, who is told what it frees.
    return permissions['order.approve'][person.role] ? { ...order, committed_cents: await committedOf(tx, id) } : order;
  });
}

export async function getOrders(person: AuthContext, query: URLSearchParams, db: Database = database()) {
  const projectIds = authorize(person, 'order.read') === 'organization' ? undefined : person.projectIds;
  const page = readPage(query);
  const { status, q, ...asked } = readFields(filters, Object.fromEntries(query), unreadable);
  if (asked.project_id) authorizeProject(person, 'order.read', asked.project_id);
  const reach = { ...asked, projectIds };
  return withOrganization(db, person.organizationId, async (tx) => {
    const { data, next_cursor } = toPage(await listOrders(tx, page, { status, q, ...reach }), page, ({ place }) => place);
    return { data: data.map(({ place, ...order }) => order), next_cursor, counts: await countOrders(tx, reach) };
  });
}

/** Only a draft changes, and the prices that it already had stay unless the person writes others. */
export async function editOrder(person: AuthContext, id: string, input: unknown, db: Database = database()) {
  authorize(person, 'order.update');
  const { version, ...asked } = readFields(changes, input, invalid);
  return withOrganization(db, person.organizationId, async (tx) => {
    await findOrder(tx, person, id);
    const { projectId, summary, author } = await destination(tx, person, asked.location_id, asked.supplier_id);
    const draft = await findOrder(tx, person, id, true);
    if (!reachesOrder(person, 'order.update', draft)) throw new AppError('FORBIDDEN', 'Solo puedes editar los pedidos que creaste.');
    if (draft.version !== version) throw new AppError('VERSION_CONFLICT', orders.messages.changed, undefined, await complete(tx, draft));
    if (draft.status !== 'draft') throw new AppError('INVALID_TRANSITION', 'Este pedido ya no es un borrador. No se puede editar.');
    const { lines, amounts } = await settle(tx, asked, projectId, draft.tax_rate, await orderItems(tx, id));
    const { items: _, ...rest } = asked;
    return complete(tx, (await editRecord(tx, orders, author, draft.id, version, { ...rest, project_id: projectId, ...amounts }, `Editó ${summary}.`, linesOf(tx, person, draft.id, lines))) as unknown as SavedOrder);
  });
}

/** A new draft with the same materials, at the prices of today. It says which ones the supplier no longer sells. */
export async function duplicateOrder(person: AuthContext, asked: string, input: unknown, db: Database = database()) {
  authorize(person, 'order.create');
  const { id } = readFields(z.strictObject({ id: uuid }), input, invalid);
  return withOrganization(db, person.organizationId, async (tx) => {
    const order = await findOrder(tx, person, asked);
    const [before] = (await findRecords(tx, orders, [id])) as unknown as SavedOrder[];
    if (before && (before.id === order.id || before.created_by !== person.userId || before.supplier_id !== order.supplier_id)) throw new AppError('IDEMPOTENCY_CONFLICT', orders.messages.duplicate);
    const lines = await orderItems(tx, order.id);
    const sold = new Set((await findRecords(tx, products, lines.map(({ product_id }) => product_id))).filter(({ archived_at }) => !archived_at).map((one) => one.id));
    // What the copy does not have, so the second answer says the same as the first.
    const answer = (record: Awaited<ReturnType<typeof complete>>) => ({ ...record, left_out: lines.filter(({ product_id }) => !record.items.some((one) => one.product_id === product_id)).map(({ product_name }) => product_name) });
    if (before) return { record: answer(await complete(tx, before)), created: false };
    const items = lines.filter(({ product_id }) => sold.has(product_id)).map(({ product_id, budget_category_id, quantity }) => ({ id: crypto.randomUUID(), product_id, budget_category_id, quantity }));
    const { record, created } = await createOrder(person, { id, supplier_id: order.supplier_id, location_id: order.location_id, notes: order.notes, items }, tx as unknown as Database);
    return { record: answer(record), created };
  });
}

/** The ones of these that this person can see, whole, for the phone. */
export async function readOrders(tx: Transaction, person: AuthContext, ids: string[]) {
  const found = (await findRecords(tx, orders, ids)) as unknown as SavedOrder[];
  const shown = [];
  for (const order of found) if (reachesOrder(person, 'order.read', order)) shown.push(await complete(tx, order));
  return shown;
}

/**
 * Saves a draft that a phone captured without a signal. The phone can change it again before it knows that
 * the one before had arrived: that is not a conflict, because nobody else wrote in between.
 */
export async function saveCapturedOrder(person: AuthContext, { id, version, ...draft }: { id: string; version?: unknown }, db: Database, deviceId: string) {
  try {
    return await (version === undefined ? createOrder(person, { id, ...draft }, db).then(({ record }) => record) : editOrder(person, id, { ...draft, version }, db));
  } catch (error) {
    if (!(error instanceof AppError) || !['IDEMPOTENCY_CONFLICT', 'VERSION_CONFLICT'].includes(error.code)) throw error;
    const current = await withOrganization(db, person.organizationId, (tx) => versionLeftByPhone(tx, id, { userId: person.userId, deviceId }));
    if (current !== undefined) return editOrder(person, id, { ...draft, version: current }, db);
    if (version === undefined) return editOrder(person, id, { ...draft, version: 1 }, db);
    throw error;
  }
}
