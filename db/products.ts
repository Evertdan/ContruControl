import { sql } from 'drizzle-orm';
import { AppError } from '@/core/shared/errors';
import type { Page } from '@/lib/server/page';
import { plain } from './clients';
import type { Kind, Saved } from './records';
import type { Transaction } from './tenant';

export type ProductFields = { supplier_id: string; material_id: string | null; name: string; unit: string; category: string | null; current_price_cents: number; /** In cash, its VAT is never recovered. */ is_fuel: boolean };
export type Product = Saved<ProductFields>;
/** What each supplier sells. The one that is linked to a material can be compared with others. */
export const products: Kind<ProductFields> = {
  table: 'products',
  entityType: 'product',
  action: 'product.write',
  fields: ['supplier_id', 'material_id', 'name', 'unit', 'category', 'current_price_cents', 'is_fuel'],
  // With the day of its last price, which the phone keeps to say it without a signal.
  columns: sql.raw(`id, supplier_id, material_id, name, unit, category, current_price_cents::float8 as current_price_cents, is_fuel, version, archived_at,
    (select (h.created_at at time zone o.timezone)::date::text from product_prices h join organizations o on o.id = h.organization_id where h.product_id = products.id order by h.created_at desc, h.id desc limit 1) as priced_on`),
  messages: { missing: 'No encontramos este producto.', duplicate: 'Ese producto ya existe con otros datos.', changed: 'Alguien cambió este producto. Revisa los datos actuales.' },
};

/** When the price was last confirmed, and how much it moved from the one before. The first one has no change. */
export type PriceMove = { priced_on: string; change_cents: number | null };
const moves = sql`cross join lateral (
  select (h.created_at at time zone o.timezone)::date::text as priced_on, (h.price_cents - h.before)::float8 as change_cents
  from (select created_at, price_cents, lead(price_cents) over (order by created_at desc, id desc) as before from product_prices where product_id = p.id) h order by h.created_at desc limit 1) move`;

export type ProductFilter = { archived: boolean; q: string; supplier_id?: string | undefined };
export async function listProducts(tx: Transaction, { after, limit }: Page, { archived, q, supplier_id }: ProductFilter): Promise<(Product & PriceMove)[]> {
  // First the page: how much each price moved is only looked up for what is shown.
  const page = sql`
    select p.* from products p where (p.archived_at is not null) = ${archived} ${supplier_id ? sql`and p.supplier_id = ${supplier_id}` : sql``}
      ${q ? sql`and (position(${plain(sql`${q}::text`)} in ${plain(sql`p.name`)}) > 0 or position(${plain(sql`${q}::text`)} in ${plain(sql`coalesce(p.category, '')`)}) > 0)` : sql``}
      ${after ? sql`and (lower(p.name), p.id) > (lower(${after[0]}), ${after[1]}::uuid)` : sql``} order by lower(p.name), p.id limit ${limit + 1}`;
  const { rows } = await tx.execute<Product & PriceMove>(sql`
    select p.id, p.supplier_id, s.name as supplier, p.material_id, p.name, p.unit, p.category, p.current_price_cents::float8 as current_price_cents, p.is_fuel, p.version, p.archived_at, move.priced_on, move.change_cents
    from (${page}) p join suppliers s on s.id = p.supplier_id join organizations o on o.id = p.organization_id ${moves} order by lower(p.name), p.id`);
  return rows;
}

export type Offer = PriceMove & { material_id: string; product_id: string; supplier_id: string; supplier: string; price_cents: number; over_cheapest_cents: number };
/** Who sells these materials now, from the cheapest of each one, and how much more than it the others ask for. */
export async function offersOf(tx: Transaction, materialIds: string[]): Promise<Offer[]> {
  const { rows } = await tx.execute<Offer>(sql`
    select p.material_id, p.id as product_id, p.supplier_id, s.name as supplier, p.current_price_cents::float8 as price_cents, move.priced_on, move.change_cents,
      (p.current_price_cents - min(p.current_price_cents) over (partition by p.material_id))::float8 as over_cheapest_cents
    from products p join suppliers s on s.id = p.supplier_id join organizations o on o.id = p.organization_id ${moves}
    where p.material_id = any(${sql.param(materialIds)}::uuid[]) and p.archived_at is null and s.archived_at is null order by p.material_id, p.current_price_cents, lower(s.name), p.id`);
  return rows;
}

export type Price = { id: string; price_cents: number; change_cents: number | null; recorded_at: string; created_by: string; author: string | null };
/** The newest first, each with who captured it and how much it moved. */
export async function pricesOf(tx: Transaction, productId: string, limit: number): Promise<Price[]> {
  const { rows } = await tx.execute<Price>(sql`
    select h.id, h.price_cents::float8 as price_cents, (h.price_cents - lead(h.price_cents) over (order by h.created_at desc, h.id desc))::float8 as change_cents,
      to_char(h.created_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as recorded_at, h.created_by, (select name from team_members m where m.user_id = h.created_by limit 1) as author
    from product_prices h where h.product_id = ${productId} order by h.created_at desc, h.id desc limit ${limit}`);
  return rows;
}

export async function firstPrice(tx: Transaction, productId: string): Promise<number | undefined> {
  const { rows } = await tx.execute<{ price: number }>(sql`select price_cents::float8 as price from product_prices where product_id = ${productId} order by created_at, id limit 1`);
  return rows[0]?.price;
}

/** Answers whether it is new. The product must be locked, so that the last price saved is also the current one. */
export async function addPrice(tx: Transaction, author: { organizationId: string; userId: string }, id: string, productId: string, price: number): Promise<boolean> {
  // The clock and not the start of the transaction: one that waited for its turn is the later one.
  const { rowCount } = await tx.execute(sql`
    insert into product_prices (id, organization_id, created_by, created_at, product_id, price_cents) values (${id}, ${author.organizationId}, ${author.userId}, clock_timestamp(), ${productId}, ${price}) on conflict (id) do nothing`);
  if (rowCount) return true;
  const { rows } = await tx.execute(sql`select 1 from product_prices where id = ${id} and product_id = ${productId} and price_cents = ${price}`);
  if (!rows[0]) throw new AppError('IDEMPOTENCY_CONFLICT', 'Ese precio ya se guardó con otros datos.');
  return false;
}
export async function setCurrentPrice(tx: Transaction, productId: string, price: number): Promise<void> {
  await tx.execute(sql`update products set current_price_cents = ${price} where id = ${productId}`);
}
