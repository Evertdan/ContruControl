import { sql } from 'drizzle-orm';
import { valueOf, type UnitCost } from '@/core/shared/material-value';
import type { Page } from '@/lib/server/page';
import { plain } from './clients';
import type { Kind, Saved } from './records';
import type { Transaction } from './tenant';

export type MaterialFields = { name: string; unit: string; category: string | null };
/** The last cost is what was paid the last time, and it is not edited by hand. It has no VAT, unless nobody recovers it. */
export type Material = Saved<MaterialFields> & { last_cost_cents: number };
/** The materials that the company uses, whoever sells them. */
export const materials: Kind<MaterialFields> = {
  table: 'materials',
  entityType: 'material',
  action: 'material.write',
  fields: ['name', 'unit', 'category'],
  columns: sql.raw('id, name, unit, category, round(coalesce(last_subtotal_cents, last_cost_cents))::float8 as last_cost_cents, version, archived_at'),
  messages: { missing: 'No encontramos este material.', duplicate: 'Ese material ya existe con otros datos.', changed: 'Alguien cambió este material. Revisa los datos actuales.' },
};

export async function listMaterials(tx: Transaction, { after, limit }: Page, { archived, q }: { archived: boolean; q: string }): Promise<Material[]> {
  const found = ['name', 'category'].map((name) => sql`position(${plain(sql`${q}::text`)} in ${plain(sql`coalesce(${sql.identifier(name)}, '')`)}) > 0`);
  const { rows } = await tx.execute<Material>(sql`
    select ${materials.columns} from materials
    where (archived_at is not null) = ${archived} ${q ? sql`and (${sql.join(found, sql` or `)})` : sql``} ${after ? sql`and (lower(name), id) > (lower(${after[0]}), ${after[1]}::uuid)` : sql``}
    order by lower(name), id limit ${limit + 1}`);
  return rows;
}

/** What one unit cost the last time. Without a total nobody knows its VAT: it was saved before that was kept. */
export async function lastCostOf(tx: Transaction, id: string): Promise<{ subtotal: string; total: string | null }> {
  const { rows } = await tx.execute<{ subtotal: string; total: string | null }>(sql`
    select trim_scale(coalesce(last_subtotal_cents, last_cost_cents))::text as subtotal, trim_scale(last_total_cents)::text as total from materials where id = ${id}`);
  return rows[0]!;
}

/** Whether something was already counted, priced or sold in its unit. */
export async function isMeasured(tx: Transaction, id: string): Promise<boolean> {
  const { rows } = await tx.execute<{ used: boolean }>(sql`select last_cost_cents > 0 or exists (select 1 from stock_movements where material_id = ${id}) or exists (select 1 from material_minimums where material_id = ${id}) or exists (select 1 from products where material_id = ${id}) as used from materials where id = ${id}`);
  return rows[0]!.used;
}

const reason = 'Existencia inicial';
export type Start = { location_id: string | null; quantity: string; unit_cost_cents: number; minimum_quantity: string | null; is_in_costs: boolean | null; is_tax_included: boolean | null };
/** What was said when the material was registered. Without stock and with a rate of 0, both answers about the VAT saved the same: it is the one that is asked again. */
export async function findStart(tx: Transaction, materialId: string, asked: boolean | null): Promise<Start> {
  const { rows } = await tx.execute<Start>(sql`
    select coalesce(s.to_location_id, n.location_id) as location_id, coalesce(trim_scale(s.quantity)::text, '0') as quantity, coalesce(s.unit_cost_cents, m.last_cost_cents)::float8 as unit_cost_cents, trim_scale(n.minimum_quantity)::text as minimum_quantity, s.is_in_costs,
      case when s.id is not null then s.is_tax_included when m.last_total_cents = m.last_subtotal_cents then ${asked}::boolean when m.last_total_cents is not null then m.last_subtotal_cents < m.last_cost_cents end as is_tax_included
    from materials m
    left join lateral (select * from stock_movements where material_id = m.id and type = 'adjustment' and reason = ${reason} order by created_at limit 1) s on true
    left join lateral (select * from material_minimums where material_id = m.id order by created_at limit 1) n on true where m.id = ${materialId}`);
  return rows[0]!;
}
/** The stock is only what the movements say, so the first one is an adjustment. The cost stays even if there is none left, with its VAT if the person said it. Answers the movement, if there was something. */
export async function addStart(tx: Transaction, author: { organizationId: string; userId: string }, materialId: string, { location_id, quantity, unit_cost_cents, minimum_quantity, is_in_costs, is_tax_included }: Start, cost?: UnitCost): Promise<{ id: string; day: string } | undefined> {
  let movement: { id: string; day: string } | undefined;
  const value = cost && valueOf(cost, quantity);
  if (Number(quantity) > 0) {
    const { rows } = await tx.execute<{ id: string; day: string }>(sql`
      insert into stock_movements (id, organization_id, created_by, material_id, type, to_location_id, quantity, unit_cost_cents, occurred_on, reason, is_in_costs, is_tax_included, subtotal_cents, total_cents)
      select gen_random_uuid(), id, ${author.userId}, ${materialId}, 'adjustment', ${location_id}, ${quantity}::numeric, ${unit_cost_cents}, (now() at time zone timezone)::date, ${reason}, ${is_in_costs}, ${is_tax_included}, ${value?.subtotal ?? null}, ${value?.total ?? null} from organizations where id = ${author.organizationId} returning id, occurred_on::text as day`);
    movement = rows[0];
  }
  if (unit_cost_cents) await tx.execute(sql`update materials set last_cost_cents = ${unit_cost_cents}, last_subtotal_cents = ${cost?.subtotal ?? null}, last_total_cents = ${cost?.total ?? null} where id = ${materialId}`);
  if (location_id && minimum_quantity !== null) await setMinimum(tx, author, materialId, location_id, minimum_quantity);
  return movement;
}
/** Below this quantity in this place, it is time to order. */
export async function setMinimum(tx: Transaction, author: { organizationId: string; userId: string }, materialId: string, locationId: string, quantity: string): Promise<void> {
  await tx.execute(sql`
    insert into material_minimums (id, organization_id, created_by, material_id, location_id, minimum_quantity) values (gen_random_uuid(), ${author.organizationId}, ${author.userId}, ${materialId}, ${locationId}, ${quantity}::numeric)
    on conflict (material_id, location_id) do update set minimum_quantity = excluded.minimum_quantity`);
}
export async function findMinimum(tx: Transaction, materialId: string, locationId: string): Promise<string | null> {
  const { rows } = await tx.execute<{ minimum: string }>(sql`select trim_scale(minimum_quantity)::text as minimum from material_minimums where material_id = ${materialId} and location_id = ${locationId}`);
  return rows[0]?.minimum ?? null;
}
export const removeMinimum = async (tx: Transaction, materialId: string, locationId: string): Promise<void> =>
  void (await tx.execute(sql`delete from material_minimums where material_id = ${materialId} and location_id = ${locationId}`));
