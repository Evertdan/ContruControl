import { sql } from 'drizzle-orm';
import type { Kind, Saved } from './records';
import type { Transaction } from './tenant';

export type QuoteFields = {
  client_id: string | null;
  project_name: string;
  surface_m2: string | null;
  levels: number | null;
  validity_days: number;
  payment_terms: string | null;
  advance_rate: string;
  markup_rate: string;
  notes: string | null;
  cost_cents: number;
  items_cents: number;
  rounding_cents: number;
  target_subtotal_cents: number | null;
  subtotal_cents: number;
  tax_rate: string;
  tax_cents: number;
  total_cents: number;
};
export type Quote = Saved<QuoteFields> & { status: string; folio: string | null; created_by: string };
export type QuoteItem = {
  id: string;
  concept_id: string | null;
  name: string;
  category: string | null;
  unit: string;
  quantity: string;
  quantity_is_manual: boolean;
  unit_cost_cents: number;
  unit_price_cents: number;
  total_cents: number;
};

export const quotes: Kind<QuoteFields> = {
  table: 'quotes',
  entityType: 'quote',
  action: 'quote.update',
  fields: [
    'client_id', 'project_name', 'surface_m2', 'levels', 'validity_days', 'payment_terms', 'advance_rate', 'markup_rate', 'notes',
    'cost_cents', 'items_cents', 'rounding_cents', 'target_subtotal_cents', 'subtotal_cents', 'tax_rate', 'tax_cents', 'total_cents',
  ],
  // Amounts fit in a number: the application refuses larger ones.
  columns: sql.raw(`id, version, null as archived_at, status, folio, created_by, client_id, project_name, trim_scale(surface_m2)::text as surface_m2, levels,
    validity_days, payment_terms, trim_scale(advance_rate)::text as advance_rate, trim_scale(markup_rate)::text as markup_rate, notes,
    cost_cents::float8 as cost_cents, items_cents::float8 as items_cents, rounding_cents::float8 as rounding_cents, target_subtotal_cents::float8 as target_subtotal_cents,
    subtotal_cents::float8 as subtotal_cents, trim_scale(tax_rate)::text as tax_rate, tax_cents::float8 as tax_cents, total_cents::float8 as total_cents`),
  messages: { missing: 'No encontramos esta cotización.', duplicate: 'Esa cotización ya existe con otros datos.', changed: 'Alguien cambió esta cotización. Revisa los datos actuales.' },
};

export async function quoteItems(tx: Transaction, quoteId: string): Promise<QuoteItem[]> {
  const { rows } = await tx.execute<QuoteItem>(sql`
    select id, concept_id, name, category, unit, trim_scale(quantity)::text as quantity, quantity_is_manual,
      unit_cost_cents::float8 as unit_cost_cents, unit_price_cents::float8 as unit_price_cents, total_cents::float8 as total_cents
    from quote_items where quote_id = ${quoteId} order by position`);
  return rows;
}

/** Answers false if an id already belongs to a line of another quote. */
export async function replaceQuoteItems(tx: Transaction, organizationId: string, userId: string, quoteId: string, items: QuoteItem[]): Promise<boolean> {
  await tx.execute(sql`delete from quote_items where quote_id = ${quoteId}`);
  const { rowCount } = await tx.execute(sql`
    insert into quote_items (id, organization_id, created_by, quote_id, concept_id, name, category, unit, quantity, quantity_is_manual, unit_cost_cents, unit_price_cents, total_cents, position)
    select i.id, ${organizationId}, ${userId}, ${quoteId}, i.concept_id, i.name, i.category, i.unit, i.quantity, i.quantity_is_manual, i.unit_cost_cents, i.unit_price_cents, i.total_cents, i.position
    from rows from (jsonb_to_recordset(${JSON.stringify(items)}::jsonb) as (id uuid, concept_id uuid, name text, category text, unit text, quantity numeric,
      quantity_is_manual boolean, unit_cost_cents bigint, unit_price_cents bigint, total_cents bigint)) with ordinality
      as i(id, concept_id, name, category, unit, quantity, quantity_is_manual, unit_cost_cents, unit_price_cents, total_cents, position)
    on conflict (id) do nothing`);
  return rowCount === items.length;
}

/** The client must never see amounts that change: a draft that is edited is shared again. */
export async function revokeQuoteLinks(tx: Transaction, quoteId: string): Promise<void> {
  await tx.execute(sql`update quote_share_links set revoked_at = now() where quote_id = ${quoteId} and revoked_at is null`);
}
