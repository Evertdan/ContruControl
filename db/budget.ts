import { sql } from 'drizzle-orm';
import { costOf, type Purchase } from '@/core/shared/cost-vat';
import { AppError } from '@/core/shared/errors';
import type { Page } from '@/lib/server/page';
import { committed, isCommitted } from './orders';
import type { Kind, Saved } from './records';
import type { Transaction } from './tenant';
import { isFuel } from './transactions';

export type CategoryFields = { project_id: string; name: string };
export type ItemFields = {
  project_id: string; budget_category_id: string; name: string; unit: string; quantity: string;
  unit_cost_cents: number; unit_price_cents: number; total_cost_cents: number; total_price_cents: number;
};
export type Category = Saved<CategoryFields>;
export type Item = Saved<ItemFields>;

export const categories: Kind<CategoryFields> = {
  table: 'budget_categories',
  entityType: 'budget_category',
  action: 'budget.update',
  fields: ['project_id', 'name'],
  columns: sql`id, version, project_id, name`,
  messages: { missing: 'No encontramos esta partida.', duplicate: 'Esa partida ya existe con otros datos.', changed: 'Alguien cambió esta partida. Revisa los datos actuales.' },
};
export const budgetItems: Kind<ItemFields> = {
  table: 'budget_items',
  entityType: 'budget_item',
  action: 'budget.update',
  fields: ['project_id', 'budget_category_id', 'name', 'unit', 'quantity', 'unit_cost_cents', 'unit_price_cents', 'total_cost_cents', 'total_price_cents'],
  columns: sql`id, version, project_id, budget_category_id, name, unit, trim_scale(quantity)::text as quantity, unit_cost_cents::float8 as unit_cost_cents, unit_price_cents::float8 as unit_price_cents,
    total_cost_cents::float8 as total_cost_cents, total_price_cents::float8 as total_price_cents`,
  messages: { missing: 'No encontramos este concepto.', duplicate: 'Ese concepto ya existe con otros datos.', changed: 'Alguien cambió este concepto. Revisa los datos actuales.' },
};

export type BudgetLine = { id: string; version: number; name: string; items: number; adjustment_cents: number; budget_cents: number };
/** Every category with what it is expected to cost: its concepts and its adjustment. */
export async function listCategories(tx: Transaction, projectId: string): Promise<BudgetLine[]> {
  const { rows } = await tx.execute<BudgetLine>(sql`
    select c.id, c.version, c.name, count(i.id)::int as items, c.adjustment_cents::float8 as adjustment_cents, (c.adjustment_cents + coalesce(sum(i.total_cost_cents), 0))::float8 as budget_cents
    from budget_categories c left join budget_items i on i.budget_category_id = c.id
    where c.project_id = ${projectId} group by c.id order by c.created_at, c.position, c.id`);
  return rows;
}

/** What a category is expected to cost and what it already cost. */
export async function categorySpending(tx: Transaction, id: string): Promise<{ name: string; budget_cents: number; spent_cents: number } | null> {
  const { rows } = await tx.execute<{ name: string; budget_cents: number; spent_cents: number }>(sql`
    select c.name, (c.adjustment_cents + (select coalesce(sum(total_cost_cents), 0) from budget_items where budget_category_id = c.id))::float8 as budget_cents,
      (select coalesce(sum(amount_cents), 0) from cost_entries where budget_category_id = c.id)::float8 as spent_cents
    from budget_categories c where c.id = ${id}`);
  return rows[0] ?? null;
}

/** The concepts of a project, to know which ones a file repeats. */
export async function budgetNames(tx: Transaction, projectId: string): Promise<{ category_id: string; name: string }[]> {
  const { rows } = await tx.execute<{ category_id: string; name: string }>(sql`select budget_category_id as category_id, name from budget_items where project_id = ${projectId}`);
  return rows;
}

export async function adjustCategory(tx: Transaction, id: string, adjustmentCents: number): Promise<void> {
  await tx.execute(sql`update budget_categories set adjustment_cents = ${adjustmentCents} where id = ${id}`);
}

// The ones created together, from a quote or a file, share the date and keep the order of their position.
const place = sql`(to_char(created_at at time zone 'utc', 'YYYYMMDDHH24MISSUS') || lpad(position::text, 10, '0')) collate "C"`;
export async function listItems(tx: Transaction, projectId: string, categoryId: string | undefined, { after, limit }: Page): Promise<(Item & { place: string })[]> {
  const { rows } = await tx.execute<Item & { place: string }>(sql`
    select ${budgetItems.columns}, ${place} as place from budget_items
    where project_id = ${projectId} ${categoryId ? sql`and budget_category_id = ${categoryId}` : sql``} ${after ? sql`and (${place}, id) > (${after[0]}, ${after[1]}::uuid)` : sql``}
    order by ${place}, id limit ${limit + 1}`);
  return rows;
}

/** Deletes a line of the budget, unless an expense, an order or an estimate already uses it. */
export async function deleteLine(tx: Transaction, table: 'budget_categories' | 'budget_items', id: string): Promise<void> {
  await tx.execute(sql`delete from ${sql.identifier(table)} where id = ${id}`).catch((error) => {
    if (error.cause?.code !== '23503') throw error;
    throw new AppError('INVALID_TRANSITION', table === 'budget_items' ? 'Este concepto ya está en una estimación. No se puede quitar.' : 'Esta partida ya tiene conceptos, movimientos o fotos. No se puede quitar.');
  });
}

/** A line without id is what has none. */
export type LineMoney = { id: string | null; name: string; budget_cents: number; spent_cents: number; committed_cents: number };
/** Every line with what it was expected to cost, what it cost and what is ordered and did not arrive. The last one is what has no line. */
export async function linesMoney(tx: Transaction, projectId: string): Promise<LineMoney[]> {
  const { rows } = await tx.execute<LineMoney>(sql`
    with spent as (select budget_category_id as line, sum(amount_cents) as cents from cost_entries where project_id = ${projectId} group by 1),
      ordered as (select i.budget_category_id as line, sum(${committed}) as cents from purchase_order_items i join purchase_orders o on o.id = i.order_id
        where o.project_id = ${projectId} and ${isCommitted} group by 1),
      lines as (select id, name, created_at, position, adjustment_cents + (select coalesce(sum(total_cost_cents), 0) from budget_items i where i.budget_category_id = c.id) as planned from budget_categories c where project_id = ${projectId}
        union all select null, 'Sin partida', null, null, 0)
    select l.id, l.name, l.planned::float8 as budget_cents, coalesce(s.cents, 0)::float8 as spent_cents, coalesce(o.cents, 0)::float8 as committed_cents
    from lines l left join spent s on s.line is not distinct from l.id left join ordered o on o.line is not distinct from l.id order by l.created_at nulls last, l.position, l.id`);
  return rows;
}

/** `transaction_id` is the movement that a person can open; the cost of material has none. */
export type LineCost = { id: string; source_type: string; transaction_id: string | null; category: string; description: string | null; occurred_on: string; amount_cents: number; status: 'approved' | 'pending' };
/** The latest 20 costs of a line, and all the expenses that wait for an answer, with what they will cost: those are not spent yet. */
export async function lineCosts(tx: Transaction, projectId: string, line: string | null): Promise<LineCost[]> {
  const ofLine = (table: 'e' | 't') => sql`${sql.identifier(table)}.project_id = ${projectId} and ${sql.identifier(table)}.budget_category_id is not distinct from ${line}::uuid`;
  const { rows } = await tx.execute<LineCost & { purchase: Purchase | null }>(sql`
    select id, source_type, transaction_id, category, description, occurred_on::text as occurred_on, amount_cents::float8 as amount_cents, status, purchase from (
      (select e.id, e.source_type, t.id as transaction_id, e.category, coalesce(case when t.source_type = 'payable_payment' then 'IVA del p' || substr(t.description, 2) else t.description end, i.product_name, m.name, case when e.source_type = 'reversal' and exists (select 1 from equipment_events u where u.id = e.source_id) then 'Uso de equipo anulado' when e.source_type = 'reversal' and exists (select 1 from cost_entries c where c.id = e.source_id) then 'Material que ya había salido' end) as description, e.occurred_on, e.amount_cents, 'approved' as status, e.created_at, null::json as purchase
      from cost_entries e left join transactions t on t.id = e.source_id and e.source_type in ('transaction', 'reversal')
        left join reception_items r on (r.id = e.source_id or r.excess_decision_id = e.source_id) and e.source_type in ('reception_item', 'reversal') left join purchase_order_items i on i.id = r.order_item_id
        left join stock_movements s on s.id = e.source_id and e.source_type = 'stock_movement' left join materials m on m.id = s.material_id
      where ${ofLine('e')} order by e.occurred_on desc, e.created_at desc, e.id limit 20)
      union all select t.id, 'transaction', t.id, t.category, t.description, t.occurred_on, null, 'pending', t.created_at,
        json_build_object('tax_kind', p.tax_kind, 'has_invoice', t.has_invoice, 'payment_method', t.payment_method, 'subtotal_cents', t.subtotal_cents, 'total_cents', t.total_cents, 'is_fuel', ${isFuel(sql`t.id`)})
      from transactions t join projects p on p.id = t.project_id where t.type = 'expense' and t.status = 'pending' and ${ofLine('t')}
    ) one order by one.occurred_on desc, one.created_at desc, id`);
  return rows.map(({ purchase, ...one }) => (purchase ? { ...one, amount_cents: costOf(purchase) } : one));
}
