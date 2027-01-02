import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { AppError } from '@/core/shared/errors';
import { formatMxn } from '@/core/shared/money';
import { authorize, permissions } from '@/core/shared/permissions';
import { recordChange } from '@/db/activity';
import { database, type Database } from '@/db/client';
import { materials } from '@/db/materials';
import { addPrice, firstPrice, listProducts, pricesOf, products, setCurrentPrice, type Product } from '@/db/products';
import { archiveRecord, createRecord, editRecord, findRecord } from '@/db/records';
import { suppliers } from '@/db/suppliers';
import { withOrganization, type Transaction } from '@/db/tenant';
import { optional, readFields, requiredText, text } from '@/lib/server/fields';
import { readPage, toPage } from '@/lib/server/page';

const invalid = 'Revisa los datos del producto.';
const onlyOffice = 'Solo un gerente o un Admin puede bajar un precio.';
const uuid = z.uuid().toLowerCase();
const price = z.int('Escribe el precio.').positive('Escribe un precio mayor que cero.').max(100_000_000_00, 'Revisa el precio: es demasiado grande.');
const fields = { name: requiredText(200), unit: text(20).min(1, 'Escribe la unidad.') };
const newProduct = z.strictObject({ id: uuid, supplier_id: uuid, material_id: uuid.nullable().default(null), ...fields, category: optional(text(100)).default(null), price_cents: price, is_fuel: z.boolean().default(false) });
/** A screen that was open before the mark of fuel does not send it: then it stays as it is. */
const changes = z.strictObject({ version: z.int().positive(), material_id: uuid.nullable(), ...fields, category: optional(text(100)), is_fuel: z.boolean().optional() });
const newPrice = z.strictObject({ id: uuid, price_cents: price });
const filters = z.object({ archived: z.stringbool().default(false), q: text(100).default(''), supplier_id: uuid.optional() });

/** Two suppliers are only compared in the same unit: a sack against a ton says nothing. */
async function checkMaterial(tx: Transaction, id: string | null, unit: string) {
  if (!id) return;
  // Locked, so that its unit does not change meanwhile.
  const material = await findRecord(tx, materials, id, true);
  if (material.archived_at) throw new AppError('INVALID_TRANSITION', 'Ese material está archivado. Elige otro.');
  if (material.unit !== unit) throw new AppError('VALIDATION_FAILED', invalid, { unit: `El material ${material.name} se mide en ${material.unit}.` });
}
const refuseArchived = ({ archived_at }: Product) => { if (archived_at) throw new AppError('INVALID_TRANSITION', 'Este producto está archivado. Restáuralo para cambiarlo.'); };

export async function createProduct(person: AuthContext, input: unknown, db: Database = database()) {
  authorize(person, 'product.write');
  const { id, price_cents, ...asked } = readFields(newProduct, input, invalid);
  return withOrganization(db, person.organizationId, async (tx) => {
    const supplier = await findRecord(tx, suppliers, asked.supplier_id);
    if (asked.material_id) await findRecord(tx, materials, asked.material_id);
    const { created } = await createRecord(tx, products, person, id, { ...asked, current_price_cents: price_cents }, `Agregó ${asked.name} de ${supplier.name}.`, {
      value: String(price_cents),
      read: async () => String(await firstPrice(tx, id)),
      attach: async (record) => record,
      save: async () => {
        if (supplier.archived_at) throw new AppError('INVALID_TRANSITION', 'Ese proveedor está archivado. Elige otro.');
        await checkMaterial(tx, asked.material_id, asked.unit);
        await addPrice(tx, person, randomUUID(), id, price_cents);
      },
    });
    // Again, because its first price is saved after it.
    return { record: await findRecord(tx, products, id), created };
  });
}

export async function getProducts(person: AuthContext, query: URLSearchParams, db: Database = database()) {
  authorize(person, 'product.read');
  const page = readPage(query);
  const filter = readFields(filters, Object.fromEntries(query), 'No pudimos leer esta lista. Vuelve a abrirla.');
  return toPage(await withOrganization(db, person.organizationId, (tx) => listProducts(tx, page, filter)), page, ({ name }) => name);
}

/** With its latest prices: when, who, and how much each one moved. */
export async function getProduct(person: AuthContext, id: string, db: Database = database()) {
  authorize(person, 'product.read');
  return withOrganization(db, person.organizationId, async (tx) => {
    const product = await findRecord(tx, products, id);
    return { ...product, prices: await pricesOf(tx, product.id, 50) };
  });
}

/** The price has its own route, and the supplier never changes. */
export async function editProduct(person: AuthContext, id: string, input: unknown, db: Database = database()) {
  authorize(person, 'product.update');
  const { version, ...asked } = readFields(changes, input, invalid);
  return withOrganization(db, person.organizationId, async (tx) => {
    const before = await findRecord(tx, products, id, true);
    if (before.version === version) {
      refuseArchived(before);
      // The history would compare the price of a sack with the one of a ton.
      if (before.unit !== asked.unit && (await pricesOf(tx, before.id, 2)).length > 1) throw new AppError('VALIDATION_FAILED', invalid, { unit: 'Ya hay historial de precios en esta unidad. Agrega otro producto.' });
      if (before.material_id !== asked.material_id || before.unit !== asked.unit) await checkMaterial(tx, asked.material_id, asked.unit);
    }
    return editRecord(tx, products, person, id, version, { ...asked, is_fuel: asked.is_fuel ?? before.is_fuel, supplier_id: before.supplier_id, current_price_cents: before.current_price_cents }, `Editó el producto ${asked.name}.`);
  });
}

export async function archiveProduct(person: AuthContext, id: string, archived: boolean, db: Database = database()) {
  authorize(person, 'product.update');
  return withOrganization(db, person.organizationId, (tx) => archiveRecord(tx, products, person, id, archived, ({ name }) => `el producto ${name}`));
}

/** The same price again confirms it with a new date. What was already ordered keeps the price it had. */
export async function updatePrice(person: AuthContext, productId: string, input: unknown, db: Database = database()) {
  authorize(person, 'product.write');
  const { id, price_cents } = readFields(newPrice, input, 'Revisa el precio.');
  return withOrganization(db, person.organizationId, async (tx) => {
    const product = await findRecord(tx, products, productId, true);
    // One that was already saved is answered as saved, whatever happened to the product since.
    const created = await addPrice(tx, person, id, product.id, price_cents);
    if (created) refuseArchived(product);
    if (created && price_cents < product.current_price_cents && !permissions['product.lower_price'][person.role]) throw new AppError('FORBIDDEN', onlyOffice, { price_cents: onlyOffice });
    if (created && price_cents !== product.current_price_cents) await setCurrentPrice(tx, product.id, price_cents);
    if (created) {
      await recordChange(tx, {
        organizationId: person.organizationId, userId: person.userId, action: 'product.write', entityType: 'product', entityId: product.id, summary: `Actualizó el precio de ${product.name} a ${formatMxn(BigInt(price_cents))}.`,
        before: { price_cents: product.current_price_cents }, after: { price_cents },
      });
    }
    return { record: { ...(await findRecord(tx, products, product.id)), prices: await pricesOf(tx, product.id, 50) }, created };
  });
}
