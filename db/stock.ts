import { sql } from 'drizzle-orm';
import { backOfGone, takenBack, type Charge, type Cost, type Value } from '@/core/shared/material-value';
import { dec } from '@/core/shared/money';
import type { Page } from '@/lib/server/page';
import { plain } from './clients';
import { charged, isVoided, lineOrder, taxOfLines } from './orders';
import type { PlaceFields } from './places';
import type { Transaction } from './tenant';

/** Limits the projects, not the warehouses: those are of the whole company. */
export type StockReach = { projectIds?: string[] | undefined; location_id?: string | undefined };
type Column = ReturnType<typeof sql>;
const within = (project: Column, place: Column, { projectIds, location_id }: StockReach) => sql`
  ${projectIds ? sql`(${project} is null or ${project} = any(${sql.param(projectIds)}::uuid[]))` : sql`true`} ${location_id ? sql`and ${place} = ${location_id}` : sql``}`;

/** What there is and what there should be at least, of each material in each place. `of` says which materials: the database adds up only their movements. With `low`, only where some is missing, before looking for the places. */
const levels = (reach: StockReach, of = sql`is not null`, low = false) => sql`
  select coalesce(s.material_id, n.material_id) as material_id, l.id as location_id, coalesce(p.name, l.name) as name, l.kind, coalesce(s.quantity, 0) as quantity, n.minimum_quantity
  from (select * from material_stock where material_id ${of}) s full join (select * from material_minimums where material_id ${of}) n on n.material_id = s.material_id and n.location_id = s.location_id
    join inventory_locations l on l.id = coalesce(s.location_id, n.location_id) left join projects p on p.id = l.project_id
  where (coalesce(s.quantity, 0) <> 0 or n.minimum_quantity is not null) ${low ? sql`and (s.quantity < 0 or coalesce(s.quantity, 0) <= n.minimum_quantity)` : sql``} and ${within(sql`l.project_id`, sql`l.id`, reach)}`;
/** A debt of material is worth nothing: it only says that a movement is missing. */
const worth = sql`round(greatest(v.quantity, 0) * coalesce(m.last_subtotal_cents, m.last_cost_cents))`;

type PlaceLevel = { location_id: string; name: string; kind: PlaceFields['kind']; quantity: string; minimum_quantity: string | null; status: 'negative' | 'low' | 'enough' };
export type MaterialStock = { id: string; name: string; unit: string; category: string | null; quantity: string; value_cents: number; places: PlaceLevel[] };

/**
 * Each material with what there is of it in every place that is reached. One without stock is also there, unless a place was chosen.
 * It chooses the page first and adds up only its materials: after a year, the movements are thousands.
 * `materialized` adds them up once: otherwise the database can choose to do it again for each material.
 */
export async function listStock(tx: Transaction, { after, limit }: Page, { q, low, material_id, ...reach }: StockReach & { q: string; low: boolean; material_id?: string | undefined }): Promise<MaterialStock[]> {
  const found = [sql`m.name`, sql`m.category`].map((column) => sql`position(${plain(sql`${q}::text`)} in ${plain(sql`coalesce(${column}, '')`)}) > 0`);
  const some = low || reach.location_id;
  const listed = some
    ? sql`m.id in (select v.material_id from v)`
    : sql`(m.archived_at is null or exists (${levels(reach, sql`= m.id`)}))`;
  const { rows: page } = await tx.execute<{ id: string }>(sql`
    ${some ? sql`with v as materialized (${levels(reach, undefined, low)})` : sql``} select m.id from materials m
    where ${material_id ? sql`m.id = ${material_id}` : sql`true`} ${q ? sql`and (${sql.join(found, sql` or `)})` : sql``} ${after ? sql`and (lower(m.name), m.id) > (lower(${after[0]}), ${after[1]}::uuid)` : sql``} and ${listed}
    order by lower(m.name), m.id limit ${limit + 1}`);
  const ids = sql`= any(${sql.param(page.map(({ id }) => id))}::uuid[])`;
  const { rows } = await tx.execute<MaterialStock>(sql`
    with v as materialized (${levels(reach, ids)}) select m.id, m.name, m.unit, m.category, coalesce(trim_scale(sum(v.quantity))::text, '0') as quantity, coalesce(sum(${worth})::float8, 0) as value_cents,
      coalesce(json_agg(json_build_object('location_id', v.location_id, 'name', v.name, 'kind', v.kind, 'quantity', trim_scale(v.quantity)::text, 'minimum_quantity', trim_scale(v.minimum_quantity)::text,
        'status', case when v.quantity < 0 then 'negative' when v.quantity <= v.minimum_quantity then 'low' else 'enough' end) order by v.kind, lower(v.name), v.location_id) filter (where v.location_id is not null), '[]') as places
    from materials m left join v on v.material_id = m.id
    where m.id ${ids} group by m.id order by lower(m.name), m.id`);
  return rows;
}

export type PlaceTotal = { location_id: string; name: string; kind: PlaceFields['kind']; materials: number; value_cents: number };
/** How much there is in each place that has something. */
export async function totalStock(tx: Transaction, reach: StockReach): Promise<PlaceTotal[]> {
  const { rows } = await tx.execute<PlaceTotal>(sql`
    with v as (
      select v.location_id, count(*)::int as materials, sum(${worth})::float8 as value_cents
      from material_stock v join materials m on m.id = v.material_id where v.quantity <> 0 group by v.location_id)
    select l.id as location_id, coalesce(p.name, l.name) as name, l.kind, v.materials, v.value_cents
    from v join inventory_locations l on l.id = v.location_id left join projects p on p.id = l.project_id
    where ${within(sql`l.project_id`, sql`l.id`, reach)} order by l.kind, lower(coalesce(p.name, l.name)), l.id`);
  return rows;
}

export const movementViews = ['all', 'in', 'out', 'transfer'] as const;
export type MovementFilter = StockReach & { view: (typeof movementViews)[number]; material_id?: string | undefined; from?: string | undefined; to?: string | undefined };
export type Movement = {
  id: string; type: 'reception' | 'consumption' | 'transfer' | 'adjustment'; material_id: string; material: string; unit: string; quantity: string; occurred_on: string; reason: string | null; author: string | null;
  from_location_id: string | null; from_name: string | null; to_location_id: string | null; to_name: string | null; order_id: string | null; order_folio: string | null; place: string;
};
/** The newest first. A place that this person does not reach goes without its name. */
/** The page is chosen first, so the names are only read for what is shown. */
export async function listMovements(tx: Transaction, { after, limit }: Page, { view, material_id, from, to, ...reach }: MovementFilter): Promise<Movement[]> {
  const views = { all: sql`true`, in: sql`s.from_location_id is null`, out: sql`s.to_location_id is null`, transfer: sql`s.type = 'transfer'` };
  const reached = sql`select l.id, coalesce(p.name, l.name) as name from inventory_locations l left join projects p on p.id = l.project_id where`;
  const place = sql`(s.occurred_on::text || to_char(s.created_at at time zone 'utc', ' YYYYMMDDHH24MISSUS'))`;
  const { rows } = await tx.execute<Movement>(sql`
    with seen as materialized (${reached} ${within(sql`l.project_id`, sql`l.id`, { projectIds: reach.projectIds })}),
    page as materialized (
      select s.id, ${place} as place from stock_movements s
      where (s.from_location_id in (select id from seen) or s.to_location_id in (select id from seen)) and ${views[view]} ${reach.location_id ? sql`and ${reach.location_id} in (select id from seen) and ${reach.location_id} in (s.from_location_id, s.to_location_id)` : sql``}
        ${material_id ? sql`and s.material_id = ${material_id}` : sql``} ${from ? sql`and s.occurred_on >= ${from}` : sql``} ${to ? sql`and s.occurred_on <= ${to}` : sql``} ${after ? sql`and (${place}, s.id) < (${after[0]}, ${after[1]}::uuid)` : sql``}
      order by place desc, s.id desc limit ${limit + 1})
    select s.id, s.type, s.material_id, m.name as material, m.unit, trim_scale(s.quantity)::text as quantity, s.occurred_on::text as occurred_on, s.reason, (select name from team_members t where t.user_id = s.created_by limit 1) as author,
      a.id as from_location_id, a.name as from_name, b.id as to_location_id, b.name as to_name, o.id as order_id, o.folio as order_folio, page.place
    from page join stock_movements s on s.id = page.id join materials m on m.id = s.material_id left join seen a on a.id = s.from_location_id left join seen b on b.id = s.to_location_id
      left join reception_items i on i.id = s.reception_item_id left join receptions r on r.id = i.reception_id left join purchase_orders o on o.id = r.order_id
    order by page.place desc, s.id desc`);
  return rows;
}

export type NewMovement = {
  id: string; type: 'consumption' | 'transfer' | 'adjustment'; material_id: string; from_location_id: string | null; to_location_id: string | null; quantity: string;
  occurred_on: string; reason: string | null; budget_category_id: string | null; from_budget_category_id: string | null; counted_quantity: string | null;
};
export async function findMovement(tx: Transaction, id: string): Promise<(NewMovement & { created_by: string }) | undefined> {
  const { rows } = await tx.execute<NewMovement & { created_by: string }>(sql`
    select id, type, material_id, from_location_id, to_location_id, trim_scale(quantity)::text as quantity, occurred_on::text as occurred_on, reason, budget_category_id, from_budget_category_id, trim_scale(counted_quantity)::text as counted_quantity, created_by from stock_movements where id = ${id}`);
  return rows[0];
}
/** Its time is the one when it got its turn, not when its request started. Answers whether it could: the same id may be of another company, which nobody can see. The value is only of what somebody is charged for, when its VAT is known. */
export async function insertMovement(tx: Transaction, { organizationId, userId }: { organizationId: string; userId: string }, one: NewMovement, unitCost: number, value?: Value): Promise<boolean> {
  const { rowCount } = await tx.execute(sql`
    insert into stock_movements (id, organization_id, created_by, material_id, type, from_location_id, to_location_id, quantity, unit_cost_cents, occurred_on, reason, budget_category_id, from_budget_category_id, counted_quantity, subtotal_cents, total_cents, created_at)
    values (${one.id}, ${organizationId}, ${userId}, ${one.material_id}, ${one.type}, ${one.from_location_id}, ${one.to_location_id}, ${one.quantity}::numeric, ${unitCost}, ${one.occurred_on}, ${one.reason}, ${one.budget_category_id}, ${one.from_budget_category_id}, ${one.counted_quantity}::numeric, ${value?.subtotal ?? null}, ${value?.total ?? null}, clock_timestamp()) on conflict (id) do nothing`);
  return rowCount === 1;
}
/** How far what was counted is from what the movements say. */
export async function differenceOf(tx: Transaction, materialId: string, locationId: string, counted: string): Promise<{ quantity: string; is_more: boolean } | undefined> {
  const { rows } = await tx.execute<{ quantity: string; is_more: boolean }>(sql`
    select trim_scale(abs(d))::text as quantity, d > 0 as is_more from (select ${counted}::numeric - coalesce((select quantity from material_stock where material_id = ${materialId} and location_id = ${locationId}), 0) as d) one where d <> 0`);
  return rows[0];
}
const enteredIn = (projectId: string, source: string, ids: Column) => sql`coalesce((select sum(e.amount_cents) from cost_entries e where e.source_type = ${source} and e.source_id in (${ids}) and e.project_id = ${projectId}), 0)`;
/** What came to a project from another place, or was there from the start, and what left it. */
const transfers = (materialId: string, locationId: string, projectId: string) => sql`
    select s.created_at, s.id, s.id, s.quantity, coalesce(s.subtotal_cents, c.cents), c.cents from stock_movements s cross join lateral (
      -- What was already in the costs of the project has no entry of its own.
      select case when s.is_in_costs then coalesce(s.total_cents, round(s.unit_cost_cents * s.quantity)) else ${enteredIn(projectId, 'stock_movement', sql`s.id`)} end as cents) c
    where s.material_id = ${materialId} and s.to_location_id = ${locationId} and s.reception_item_id is null and (s.type = 'transfer' or c.cents > 0)
    union all select s.created_at, s.id, s.id, -s.quantity, -coalesce(s.subtotal_cents, -c.cents), c.cents from stock_movements s cross join lateral (select ${enteredIn(projectId, 'stock_movement', sql`s.id`)} as cents) c
    where s.material_id = ${materialId} and s.from_location_id = ${locationId} and s.type = 'transfer'`;
/**
 * What a project was charged for a material and what it already got back, as it was saved and in that order. The project and the material are locked.
 * What is used or counted there changes nothing: it was charged when it came. Of a voided delivery only counts what it could not take back.
 * Older lines may have the same time: they are always read by id, because what already went back was calculated so.
 * `missing` is how far below zero a movement left the stock. A voided delivery was never in it, so neither its arrival nor what took it out counts.
 */
export async function chargesOf(tx: Transaction, materialId: string, locationId: string, projectId: string): Promise<Charge[]> {
  // What was charged after it had left, and went back at once: a reversal of that same cost.
  const gone = sql`select b.id, b.amount_cents from cost_entries e join cost_entries b on b.source_type = 'reversal' and b.source_id = e.id
    where e.source_type = case when s.reception_item_id is null then 'stock_movement' else 'reception_item' end and e.source_id in (coalesce(s.reception_item_id, s.id), r.excess_decision_id) and e.project_id = ${projectId}`;
  const { rows } = await tx.execute<Charge>(sql`
    with counted as (
      select s.id, sum(case when s.from_location_id = ${locationId} then case when s.type = 'adjustment' and s.counted_quantity is null then 0 else -s.quantity end
        when r.id is null then s.quantity when ${isVoided(sql`r.reception_id`)} then 0 when r.excess_decision = 'returned' then r.ok_quantity - r.excess_quantity else s.quantity end) over (order by s.created_at, s.id) as stock
      from stock_movements s left join reception_items r on r.id = s.reception_item_id where s.material_id = ${materialId} and ${locationId} in (s.from_location_id, s.to_location_id)),
    moved as (
      select s.created_at, s.id as place, s.id, case when v.is_voided then 0 else r.ok_quantity - case when r.excess_decision = 'arrived' then 0 else r.excess_quantity end end as quantity,
        case when v.is_voided then coalesce(round(${charged} * (v.total + v.back + (select coalesce(sum(g.amount_cents), 0) from (${gone}) g)) / nullif(v.total, 0)), 0) else ${charged} end as subtotal, v.total + v.back as total
      from stock_movements s join reception_items r on r.id = s.reception_item_id join purchase_order_items i on i.id = r.order_item_id
        cross join lateral (select ${isVoided(sql`r.reception_id`)} as is_voided, ${enteredIn(projectId, 'reception_item', sql`r.id, r.excess_decision_id`)} as total, ${enteredIn(projectId, 'reversal', sql`r.id, r.excess_decision_id`)} as back) v
      where s.material_id = ${materialId} and s.to_location_id = ${locationId}
      union all select s.created_at, s.id, g.id, 0, 0, g.amount_cents from stock_movements s left join reception_items r on r.id = s.reception_item_id cross join lateral (${gone}) g
      where s.material_id = ${materialId} and s.to_location_id = ${locationId}
      union all ${transfers(materialId, locationId, projectId)})
    select moved.id, trim_scale(quantity)::text as quantity, subtotal::bigint::text as subtotal, total::bigint::text as total, trim_scale(case when quantity < 0 then least(-quantity, greatest(-stock, 0)) else 0 end)::text as missing
    from moved join counted on counted.id = moved.place order by created_at, place, moved.id <> place`);
  return rows;
}
/** The same as money alone, each cost and each compensation when it was saved: what is confirmed late was not there when something left. A compensation has the part of the VAT of its cost. */
export async function costsOf(tx: Transaction, materialId: string, locationId: string, projectId: string): Promise<Cost[]> {
  const { rows } = await tx.execute<Cost>(sql`
    with moved (at, place, id, quantity, subtotal, total) as (${transfers(materialId, locationId, projectId)})
    select subtotal::bigint::text as subtotal, total::bigint::text as total from (
      select at, subtotal, total from moved
      union all select m.at, round(p.subtotal * m.cents / e.amount_cents), m.cents
      from stock_movements s left join reception_items r on r.id = s.reception_item_id left join purchase_order_items i on i.id = r.order_item_id
        join cost_entries e on e.source_type = case when r.id is null then 'stock_movement' else 'reception_item' end and e.source_id in (coalesce(r.id, s.id), r.excess_decision_id) and e.project_id = ${projectId} and e.amount_cents > 0
        cross join lateral (select case when r.id is null then coalesce(s.subtotal_cents, e.amount_cents) when e.source_id = r.id then r.total_cents else round(r.excess_quantity * i.unit_price_cents) end::numeric as subtotal) p
        cross join lateral (select case when e.source_id = r.id then s.created_at else e.created_at end as at, e.amount_cents as cents where r.id is not null
          union all select b.created_at, b.amount_cents from cost_entries b where b.source_type = 'reversal' and b.source_id in (e.id, e.source_id) and b.project_id = e.project_id) m
      where s.material_id = ${materialId} and s.to_location_id = ${locationId}) one
    order by at, total desc`);
  return rows;
}
/** What a project is charged for the material that comes from outside, or gets back for the one that leaves. */
export async function chargeMovement(tx: Transaction, { organizationId, userId }: { organizationId: string; userId: string }, movementId: string, { project_id, budget_category_id, cents, day }: { project_id: string; budget_category_id: string | null; cents: bigint; day: string }): Promise<void> {
  if (cents === 0n) return;
  await tx.execute(sql`
    insert into cost_entries (id, organization_id, created_by, project_id, budget_category_id, category, occurred_on, amount_cents, source_type, source_id)
    values (gen_random_uuid(), ${organizationId}, ${userId}, ${project_id}, ${budget_category_id}, 'materials', ${day}, ${cents}, 'stock_movement', ${movementId})`);
}
/**
 * After something is charged for material: a delivery, an excess that is confirmed or what comes from another place. The part that had already left goes back at once, with a reversal of each of those costs.
 * `sources` are the ones of the costs. The project and the materials are locked.
 */
export async function giveBackGone(tx: Transaction, { organizationId, userId }: { organizationId: string; userId: string }, sources: string[]): Promise<void> {
  const { rows } = await tx.execute<{ id: string; movement_id: string; material_id: string; location_id: string; project_id: string; quantity: string; cents: string }>(sql`
    select e.id, s.id as movement_id, s.material_id, s.to_location_id as location_id, e.project_id, e.amount_cents::text as cents, trim_scale(case when i.id is null then s.quantity when e.source_id = i.id then i.ok_quantity - i.excess_quantity else i.excess_quantity end)::text as quantity
    from cost_entries e left join reception_items i on e.source_type = 'reception_item' and e.source_id in (i.id, i.excess_decision_id) left join purchase_order_items o on o.id = i.order_item_id
      join stock_movements s on (e.source_type = 'stock_movement' and s.id = e.source_id) or s.reception_item_id = i.id
    where e.source_id = any(${sql.param(sources)}::uuid[]) and e.source_type in ('reception_item', 'stock_movement') and e.amount_cents > 0 order by ${lineOrder('o')}, e.created_at, e.id`);
  const parts: { id: string; cents: string }[] = [];
  for (const material of new Set(rows.map(({ material_id }) => material_id))) {
    const some = rows.filter(({ material_id }) => material_id === material);
    const { location_id, project_id } = some[0]!;
    const back = backOfGone(await chargesOf(tx, material, location_id, project_id), new Map(some.map((one) => [one.movement_id, { units: dec(one.quantity), cents: BigInt(one.cents) }])));
    const shares = takenBack([{ total: String(back) }], some.map(({ cents }) => BigInt(cents)));
    parts.push(...some.map(({ id }, index) => ({ id, cents: String(shares[index]) })));
  }
  await tx.execute(sql`
    insert into cost_entries (id, organization_id, created_by, project_id, budget_category_id, category, occurred_on, amount_cents, source_type, source_id, created_at)
    select gen_random_uuid(), ${organizationId}, ${userId}, e.project_id, e.budget_category_id, e.category, e.occurred_on, -p.cents, 'reversal', e.id, clock_timestamp()
    from cost_entries e join jsonb_to_recordset(${JSON.stringify(parts)}::jsonb) as p(id uuid, cents bigint) on p.id = e.id where p.cents > 0`);
}

export type KnownMaterial = { id: string; name: string; unit: string; category: string | null; archived_at: string | null; places: { location_id: string; quantity: string; minimum_quantity: string | null; budget_category_id: string | null }[] };
/**
 * What a phone keeps of each material: no costs, only the last line where it was charged in each project.
 * When one delivery charged it to two lines there is no last one: nothing is suggested and the person chooses.
 */
export async function readKnownMaterials(tx: Transaction, ids: string[], projectIds?: string[]): Promise<KnownMaterial[]> {
  const { rows } = await tx.execute<KnownMaterial>(sql`
    with v as (${levels({ projectIds })})
    select m.id, m.name, m.unit, m.category, m.archived_at, coalesce(json_agg(json_build_object('location_id', v.location_id, 'quantity', trim_scale(v.quantity)::text, 'minimum_quantity', trim_scale(v.minimum_quantity)::text, 'budget_category_id', c.line) order by v.location_id) filter (where v.location_id is not null), '[]') as places
    from materials m left join v on v.material_id = m.id left join lateral (
      select case when not exists (
        select 1 from reception_items x join reception_items y on y.reception_id = x.reception_id join stock_movements o on o.reception_item_id = y.id and o.material_id = m.id
          join cost_entries f on f.source_type = 'reception_item' and f.source_id = y.id and f.amount_cents > 0
        where x.id = l.item and f.budget_category_id <> l.line) then l.line end as line from (select e.budget_category_id as line, s.reception_item_id as item from stock_movements s join cost_entries e on e.source_type = case when s.reception_item_id is null then 'stock_movement' else 'reception_item' end and e.source_id = coalesce(s.reception_item_id, s.id)
      where s.material_id = m.id and s.to_location_id = v.location_id and not exists (select 1 from reception_items x where x.id = s.reception_item_id and ${isVoided(sql`x.reception_id`)}) and e.amount_cents > 0 and e.budget_category_id is not null order by e.occurred_on desc, e.created_at desc limit 1) l) c on v.kind = 'project'
    where m.id = any(${sql.param(ids)}::uuid[]) group by m.id`);
  return rows;
}
/** The materials that were ever in these projects. */
export async function materialsOfProjects(tx: Transaction, projectIds: string[]): Promise<string[]> {
  const { rows } = await tx.execute<{ id: string }>(sql`
    select distinct material_id as id from (select material_id, location_id from material_stock union select material_id, location_id from material_minimums) s join inventory_locations l on l.id = s.location_id where l.project_id = any(${sql.param(projectIds)}::uuid[])`);
  return rows.map(({ id }) => id);
}
/** The phones keep the stock with the material, and what moved it is logged apart. */
export const changeMaterial = async (tx: Transaction, organizationId: string, id: string): Promise<void> =>
  void (await tx.execute(sql`insert into change_log (organization_id, entity_type, entity_id, operation) values (${organizationId}, 'material', ${id}, 'upsert')`));
/**
 * Leaves the materials of a delivery at what the last one that counts says: its price, with the VAT that the valid payments of a warehouse lost, as a part of the VAT of its account.
 * What a payment lost of the fuel is only of the lines that were fuel then, and the rest, of the others.
 * It is calculated from what is saved, so it does not matter in which order things happen, nor how many times. What already left keeps what it was charged.
 * Only a delivery that is new tells the VAT of a material of before. The accounts are always locked before the materials.
 */
export async function refreshCosts(tx: Transaction, delivery: string | Column, isNew = false): Promise<void> {
  const reception = typeof delivery === 'string' ? sql`${delivery}::uuid` : delivery;
  const some = sql`select s.material_id from stock_movements s join reception_items i on i.id = s.reception_item_id where i.reception_id = ${reception}`;
  await tx.execute(sql`select 1 from materials where id in (${some}) order by id for update`);
  await tx.execute(sql`
    update materials m set last_cost_cents = n.price, last_subtotal_cents = n.price + n.tax * n.lost, last_total_cents = n.price + n.tax
    from (select distinct on (s.material_id) s.material_id, r.id as reception_id, s.unit_cost_cents as price, s.unit_cost_cents * d.tax_rate as tax,
        least(coalesce((select sum(case when i.id = any(p.fuel_lines) then least(p.lost_tax_cents, p.fuel_tax_cents) / nullif(f.tax, 0) else greatest(p.lost_tax_cents - p.fuel_tax_cents, 0) / nullif(a.tax_cents - f.tax, 0) end)
          from payable_payments p cross join lateral (select ${taxOfLines(sql`a.tax_cents`, sql`a.reception_id`, sql`r.id = any(p.fuel_lines)`)} as tax) f where p.payable_id = a.id and p.cancelled_at is null), 0), 1) as lost
      from stock_movements s join reception_items i on i.id = s.reception_item_id join receptions r on r.id = i.reception_id join purchase_order_items o on o.id = i.order_item_id join purchase_orders d on d.id = r.order_id left join payables a on a.reception_id = r.id
      where s.material_id in (${some}) and not ${isVoided(sql`r.id`)} order by s.material_id, r.received_at desc, r.created_at desc, o.position desc, o.id) n
    where m.id = n.material_id and ${isNew ? sql`(m.last_total_cents is not null or n.reception_id = ${reception})` : sql`m.last_total_cents is not null`}`);
}
/** When a payment of a delivery to a warehouse, already locked, loses its VAT or stops losing it. */
export const refreshPaidCosts = (tx: Transaction, payableId: string): Promise<void> => refreshCosts(tx, sql`(select reception_id from payables where id = ${payableId})`);
