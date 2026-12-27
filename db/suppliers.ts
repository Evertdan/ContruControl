import { sql, type SQL } from 'drizzle-orm';
import { AppError } from '@/core/shared/errors';
import type { Page } from '@/lib/server/page';
import { phoneIn, plain } from './clients';
import type { Kind, Saved } from './records';
import type { Transaction } from './tenant';

export type SupplierFields = Record<'name' | 'contact_name' | 'phone', string> & Record<'email' | 'address' | 'city' | 'notes', string | null> & { categories: string[]; credit_days: number };
export type Supplier = Saved<SupplierFields>;

const fields = ['name', 'contact_name', 'phone', 'email', 'address', 'city', 'categories', 'credit_days', 'notes'] as const;
export const suppliers: Kind<SupplierFields> = {
  table: 'suppliers',
  entityType: 'supplier',
  action: 'supplier.update',
  fields: [...fields],
  columns: sql.raw(`id, ${fields.join(', ')}, version, archived_at`),
  messages: { missing: 'No encontramos este proveedor.', duplicate: 'Ese proveedor ya existe con otros datos.', changed: 'Alguien cambió este proveedor. Revisa los datos actuales.' },
};

function matches(search: string, bySales = true): SQL {
  const phone = phoneIn(search);
  const texts = [sql`s.name`, sql`coalesce(s.contact_name, '')`, ...(bySales ? [sql`array_to_string(s.categories, ' ')`] : [])].map((column) => sql`position(${plain(sql`${search}::text`)} in ${plain(column)}) > 0`);
  if (phone) texts.push(sql`position(${phone}::text in s.phone) > 0`);
  return sql`(${sql.join(texts, sql` or `)})`;
}

export type FoundSupplier = { id: string; name: string; phone: string | null; city: string | null };
/** Up to `limit`, and one more when there are others. */
export async function findSuppliers(tx: Transaction, search: string, limit: number): Promise<FoundSupplier[]> {
  const { rows } = await tx.execute<FoundSupplier>(sql`
    select id, name, phone, city from suppliers s where archived_at is null and ${matches(search, false)} order by lower(name), id limit ${limit + 1}`);
  return rows;
}

/** Limits the orders or the money to these projects, for a role that does not see the rest. */
type Projects = string[] | undefined;
const within = (projectIds: Projects) => (projectIds ? sql`and project_id = any(${sql.param(projectIds)}::uuid[])` : sql``);
/** What was received from a supplier and what is still owed for it, with VAT. */
const moneyOf = (projectIds: Projects) => sql`
  select coalesce(sum(total_cents), 0)::bigint as purchases, coalesce(sum(total_cents - paid_cents), 0)::bigint as owed, min(due_date) filter (where paid_cents < total_cents) as next_due
  from payables where supplier_id = s.id and status <> 'cancelled' ${within(projectIds)}`;

/** `money` says whose projects count, and it is missing for who cannot see it. */
export type SupplierFilter = { archived: boolean; search: string; category?: string | undefined; balance: 'all' | 'owed'; order: 'name' | 'balance'; money: { projectIds?: Projects } | null };
export type SupplierMoney = { purchases_cents: number; owed_cents: number };
export type ListedSupplier = Supplier & Partial<SupplierMoney>;

const listed = ({ archived, search, category, balance, money }: SupplierFilter) => sql`
  from suppliers s cross join lateral (${money ? moneyOf(money.projectIds) : sql`select 0::bigint as purchases, 0::bigint as owed`}) money
  where (s.archived_at is not null) = ${archived} ${search ? sql`and ${matches(search)}` : sql``} ${balance === 'owed' ? sql`and money.owed > 0` : sql``}
    ${category ? sql`and exists (select 1 from unnest(s.categories) one where ${plain(sql`one`)} = ${plain(sql`${category}::text`)})` : sql``}`;

export async function listSuppliers(tx: Transaction, { after, limit }: Page, filter: SupplierFilter): Promise<(ListedSupplier & { place: string })[]> {
  const byName = filter.order === 'name';
  const [key, type] = byName ? [sql`lower(s.name)`, sql`text`] : [sql`-money.owed`, sql`bigint`];
  // The place says its order: a page of one order is not valid in another.
  const place = after?.[0].slice(filter.order.length + 1) ?? '';
  if (after && !(after[0].startsWith(`${filter.order}:`) && (byName || /^-?\d{1,15}$/.test(place)))) throw new AppError('VALIDATION_FAILED', 'No pudimos leer esta lista. Vuelve a abrirla.');
  const { rows } = await tx.execute<ListedSupplier & { place: string }>(sql`
    select ${suppliers.columns} ${filter.money ? sql`, money.purchases::float8 as purchases_cents, money.owed::float8 as owed_cents` : sql``}, ${`${filter.order}:`}::text || (${key})::text as place
    ${listed(filter)} ${after ? sql`and (${key}, s.id) > (${place}::${type}, ${after[1]}::uuid)` : sql``} order by ${key}, s.id limit ${limit + 1}`);
  return rows;
}

/** Of the whole list, with its filter, and not only of the page. */
export async function supplierTotals(tx: Transaction, filter: SupplierFilter): Promise<{ count: number } & Partial<SupplierMoney>> {
  const { rows } = await tx.execute<{ count: number } & Partial<SupplierMoney>>(sql`
    select count(*)::int as count ${filter.money ? sql`, coalesce(sum(money.purchases), 0)::float8 as purchases_cents, coalesce(sum(money.owed), 0)::float8 as owed_cents` : sql``} ${listed(filter)}`);
  return rows[0]!;
}

/** What the active suppliers sell, to choose a filter. */
export async function supplierCategories(tx: Transaction): Promise<string[]> {
  const { rows } = await tx.execute<{ name: string }>(sql`
    select min(one) as name from suppliers, unnest(categories) one where archived_at is null group by ${plain(sql`one`)} order by ${plain(sql`min(one)`)} limit 200`);
  return rows.map(({ name }) => name);
}

export async function moneyOfSupplier(tx: Transaction, id: string, projectIds: Projects): Promise<SupplierMoney & { next_due_date: string | null }> {
  const { rows } = await tx.execute<SupplierMoney & { next_due_date: string | null }>(sql`
    select money.purchases::float8 as purchases_cents, money.owed::float8 as owed_cents, money.next_due::text as next_due_date from suppliers s cross join lateral (${moneyOf(projectIds)}) money where s.id = ${id}`);
  return rows[0]!;
}

export type SupplierOrder = { id: string; folio: string | null; project_id: string | null; status: string; created_on: string; total_cents: number };
/** The newest first, and how many were asked for in all. A draft, a rejected or a cancelled one was never asked for. */
export async function ordersOfSupplier(tx: Transaction, id: string, projectIds: Projects, limit: number): Promise<{ count: number; latest: SupplierOrder[] }> {
  const { rows } = await tx.execute<SupplierOrder & { count: number }>(sql`
    select p.id, p.folio, p.project_id, p.status, (p.created_at at time zone o.timezone)::date::text as created_on, p.total_cents::float8 as total_cents, (count(*) over ())::int as count
    from purchase_orders p join organizations o on o.id = p.organization_id
    where p.supplier_id = ${id} and p.status in ('approved', 'partial', 'received', 'closed') ${projectIds ? sql`and (p.project_id is null or p.project_id = any(${sql.param(projectIds)}::uuid[]))` : sql``} order by p.created_at desc, p.id limit ${limit}`);
  return { count: rows[0]?.count ?? 0, latest: rows.map(({ count, ...order }) => order) };
}
