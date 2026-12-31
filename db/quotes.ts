import { sql, type SQL } from 'drizzle-orm';
import { AppError } from '@/core/shared/errors';
import type { TaxKind } from '@/core/shared/tax-kind';
import type { Letterhead } from '@/lib/server/pdf';
import type { Page } from '@/lib/server/page';
import { plain } from './clients';
import type { Kind, Saved } from './records';
import type { Transaction } from './tenant';

export type QuoteFields = {
  client_id: string | null;
  project_name: string;
  location: string | null;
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
  tax_kind: TaxKind;
  /** Only in an exempt quote: the part of the cost that is materials, and the rate of the VAT that they carry. The client never sees them. */
  material_share: string | null;
  material_tax_rate: string | null;
  tax_rate: string;
  tax_cents: number;
  total_cents: number;
};
export type Quote = Saved<QuoteFields> & { status: string; folio: string | null; expires_on: string | null; created_by: string };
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
    'client_id', 'project_name', 'location', 'surface_m2', 'levels', 'validity_days', 'payment_terms', 'advance_rate', 'markup_rate', 'notes',
    'cost_cents', 'items_cents', 'rounding_cents', 'target_subtotal_cents', 'subtotal_cents', 'tax_kind', 'material_share', 'material_tax_rate', 'tax_rate', 'tax_cents', 'total_cents',
  ],
  // Amounts fit in a number: the application refuses larger ones.
  columns: sql.raw(`id, version, null as archived_at, status, folio, expires_on::text as expires_on, created_by, client_id, project_name, location, trim_scale(surface_m2)::text as surface_m2, levels,
    validity_days, payment_terms, trim_scale(advance_rate)::text as advance_rate, trim_scale(markup_rate)::text as markup_rate, notes,
    cost_cents::float8 as cost_cents, items_cents::float8 as items_cents, rounding_cents::float8 as rounding_cents, target_subtotal_cents::float8 as target_subtotal_cents,
    subtotal_cents::float8 as subtotal_cents, tax_kind, trim_scale(material_share)::text as material_share, trim_scale(material_tax_rate)::text as material_tax_rate, trim_scale(tax_rate)::text as tax_rate, tax_cents::float8 as tax_cents, total_cents::float8 as total_cents`),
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
export async function revokeQuoteLinks(tx: Transaction, quoteId: string): Promise<boolean> {
  const { rowCount } = await tx.execute(sql`update quote_share_links set revoked_at = now() where quote_id = ${quoteId} and revoked_at is null`);
  return Boolean(rowCount);
}

/** The day it is for the company. */
export async function todayOf(tx: Transaction, organizationId: string): Promise<string> {
  const { rows } = await tx.execute<{ today: string }>(sql`select (now() at time zone timezone)::date::text as today from organizations where id = ${organizationId}`);
  return rows[0]!.today;
}

/** The links that still work take the new date too: all of them show the same quote. */
export async function prepareShare(tx: Transaction, quoteId: string, folio: string, expiresOn: string): Promise<void> {
  await tx.execute(sql`update quotes set folio = ${folio}, expires_on = ${expiresOn} where id = ${quoteId}`);
  await tx.execute(sql`
    update quote_share_links l set expires_at = (${expiresOn}::date + 1)::timestamp at time zone o.timezone
    from organizations o where o.id = l.organization_id and l.quote_id = ${quoteId} and l.revoked_at is null and l.expires_at > now()`);
}

/** The link works until the last day ends for the company. */
export async function createQuoteLink(tx: Transaction, organizationId: string, userId: string, quoteId: string, hash: string, expiresOn: string): Promise<void> {
  await tx.execute(sql`
    insert into quote_share_links (id, organization_id, created_by, quote_id, token_hash, expires_at)
    select gen_random_uuid(), id, ${userId}, ${quoteId}, ${hash}, (${expiresOn}::date + 1)::timestamp at time zone timezone from organizations where id = ${organizationId}`);
}

export const quoteStatuses = ['draft', 'sent', 'accepted', 'rejected', 'expired', 'cancelled'] as const;
export type ListedQuote = Pick<Quote, 'id' | 'folio' | 'client_id' | 'project_name' | 'total_cents' | 'version'> & {
  status: (typeof quoteStatuses)[number];
  client_name: string | null;
  issued_on: string | null;
  expires_on: string | null;
};
// A quote that was sent expires when its last day ends for the company, even before the daily task marks it.
const seen = sql`
  select q.*, c.name as client_name, (q.sent_at at time zone o.timezone)::date as issued_on,
    case when q.status = 'sent' and q.expires_on < (now() at time zone o.timezone)::date then 'expired' else q.status end as shown_status,
    date_trunc('month', q.decided_at at time zone o.timezone) = date_trunc('month', now() at time zone o.timezone) as decided_this_month,
    (extract(epoch from q.created_at) * 1000000)::bigint as place
  from quotes q join organizations o on o.id = q.organization_id left join clients c on c.id = q.client_id`;

/** The newest first. */
export async function listQuotes(tx: Transaction, { after, limit }: Page, status: string, search: string, clientId?: string): Promise<(ListedQuote & { place: string })[]> {
  if (after && !/^\d{1,18}$/.test(after[0])) throw new AppError('VALIDATION_FAILED', 'No pudimos leer esta lista. Vuelve a abrirla.');
  const found = ['folio', 'client_name', 'project_name'].map((name) => sql`position(${plain(sql`${search}::text`)} in ${plain(sql`coalesce(${sql.identifier(name)}, '')`)}) > 0`);
  const { rows } = await tx.execute<ListedQuote & { place: string }>(sql`
    select id, folio, shown_status as status, client_id, client_name, project_name, issued_on::text as issued_on, expires_on::text as expires_on,
      total_cents::float8 as total_cents, version, place::text as place
    from (${seen}) list
    where ${status === 'all' ? sql`true` : sql`shown_status = ${status}`} ${search ? sql`and (${sql.join(found, sql` or `)})` : sql``} ${clientId ? sql`and client_id = ${clientId}` : sql``}
      ${after ? sql`and (place, id) < (${after[0]}::bigint, ${after[1]}::uuid)` : sql``}
    order by place desc, id desc limit ${limit + 1}`);
  return rows;
}

export type QuoteTotals = Record<'waiting' | 'accepted_this_month' | 'draft', { count: number; total_cents: number }>;
export async function quoteTotals(tx: Transaction): Promise<QuoteTotals> {
  const group = (condition: ReturnType<typeof sql>) => sql`json_build_object('count', count(*) filter (where ${condition}), 'total_cents', coalesce(sum(total_cents) filter (where ${condition}), 0))`;
  const { rows } = await tx.execute<QuoteTotals>(sql`
    select ${group(sql`shown_status = 'sent'`)} as waiting, ${group(sql`shown_status = 'accepted' and decided_this_month`)} as accepted_this_month, ${group(sql`shown_status = 'draft'`)} as draft
    from (${seen}) list`);
  return rows[0]!;
}

/** The cost that each concept has today. */
export async function conceptCosts(tx: Transaction, ids: string[]): Promise<Map<string, number>> {
  const { rows } = await tx.execute<{ id: string; cost_cents: number }>(sql`select id, cost_cents::float8 as cost_cents from concepts where id = any(${sql.param(ids)}::uuid[])`);
  return new Map(rows.map((row) => [row.id, row.cost_cents]));
}

export type SharedQuote = {
  id: string; link_id: string; folio: string; status: 'draft' | 'sent' | 'accepted' | 'rejected'; company_name: string; company_phone: string | null; logo_key: string | null; client_name: string; project_name: string;
  issued_on: string; expires_on: string; rounding_cents: number; subtotal_cents: number; tax_kind: TaxKind; tax_rate: string; tax_cents: number; total_cents: number; advance_rate: string; payment_terms: string | null; notes: string | null;
};
/** Names each column that the client may see, so a new one never gets out by accident. */
export async function findSharedQuote(tx: Transaction, hash: string): Promise<SharedQuote | undefined> {
  const { rows } = await tx.execute<SharedQuote>(sql`
    select q.id, l.id as link_id, q.folio, q.status, o.name as company_name, o.phone as company_phone, (select storage_key from files where id = o.logo_file_id and status = 'ready') as logo_key, c.name as client_name, q.project_name,
      (coalesce(q.sent_at, l.created_at) at time zone o.timezone)::date::text as issued_on, q.expires_on::text as expires_on,
      q.rounding_cents::float8 as rounding_cents, q.subtotal_cents::float8 as subtotal_cents, q.tax_kind, trim_scale(q.tax_rate)::text as tax_rate,
      q.tax_cents::float8 as tax_cents, q.total_cents::float8 as total_cents, trim_scale(q.advance_rate)::text as advance_rate, q.payment_terms, q.notes
    from quote_share_links l join quotes q on q.id = l.quote_id join clients c on c.id = q.client_id join organizations o on o.id = q.organization_id
    where l.token_hash = ${hash} and l.revoked_at is null and l.expires_at > now() and q.status in ('draft', 'sent', 'accepted', 'rejected')`);
  return rows[0];
}

/** Only the first time counts. It is a hint, because a forwarded link counts too. */
export async function markViewed(tx: Transaction, linkId: string): Promise<void> {
  await tx.execute(sql`update quote_share_links set first_viewed_at = now() where id = ${linkId} and first_viewed_at is null`);
}

export async function hasLiveLink(tx: Transaction, quoteId: string): Promise<boolean> {
  const { rows } = await tx.execute(sql`select 1 from quote_share_links where quote_id = ${quoteId} and revoked_at is null and expires_at > now() limit 1`);
  return rows.length > 0;
}

/** The day that the client got the link, which is the one that they saw. Confirming it later does not move it. */
const sharedAt = sql`coalesce((select max(l.created_at) from quote_share_links l where l.quote_id = quotes.id), now())`;

export async function markSent(tx: Transaction, quoteId: string): Promise<void> {
  await tx.execute(sql`update quotes set status = 'sent', sent_at = ${sharedAt} where id = ${quoteId}`);
}

export type Tracking = {
  created_at: string; author: string | null; sent_at: string | null; first_viewed_at: string | null; decided_at: string | null; decision_source: 'client_link' | 'manual' | null; decision_reason: string | null; has_project: boolean; /** Whether the client can still open it. */ has_link: boolean;
};
/** When each thing happened to a quote. */
export async function findTracking(tx: Transaction, quoteId: string): Promise<Tracking> {
  const at = (value: SQL) => sql`to_char(${value} at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;
  const { rows } = await tx.execute<Tracking>(sql`
    select ${at(sql`q.created_at`)} as created_at, m.name as author, ${at(sql`q.sent_at`)} as sent_at, ${at(sql`q.decided_at`)} as decided_at, q.decision_source, q.decision_reason,
      ${at(sql`(select min(first_viewed_at) from quote_share_links where quote_id = q.id)`)} as first_viewed_at, exists (select 1 from projects where quote_id = q.id) as has_project,
      exists (select 1 from quote_share_links where quote_id = q.id and revoked_at is null and expires_at > now()) as has_link
    from quotes q left join team_members m on m.organization_id = q.organization_id and m.user_id = q.created_by where q.id = ${quoteId}`);
  return rows[0]!;
}

export type Decision = { status: 'accepted' | 'rejected'; source: 'client_link' | 'manual'; reason: string | null };
/** A draft that the client answered is saved as sent and decided at once. */
export async function saveDecision(tx: Transaction, quoteId: string, { status, source, reason }: Decision): Promise<void> {
  await tx.execute(sql`
    update quotes set status = ${status}, sent_at = coalesce(sent_at, ${sharedAt}), decided_at = now(), decision_source = ${source}, decision_reason = ${reason} where id = ${quoteId}`);
}

export async function markCancelled(tx: Transaction, quoteId: string): Promise<void> {
  await tx.execute(sql`update quotes set status = 'cancelled' where id = ${quoteId}`);
}

/** The last day counts complete, in the time zone of the company. Skips a quote that somebody is answering: the next time will see it. */
export async function expireQuotes(tx: Transaction, organizationId: string): Promise<{ id: string; folio: string }[]> {
  const today = await todayOf(tx, organizationId);
  const { rows } = await tx.execute<{ id: string; folio: string }>(sql`
    update quotes set status = 'expired' where id in (select id from quotes where status = 'sent' and expires_on < ${today} order by id for update skip locked) returning id, folio`);
  return rows;
}

/** Of the organization `o`, for a document. */
export const letterhead = sql`json_build_object('name', o.name, 'rfc', o.rfc, 'phone', o.phone, 'address', o.address, 'header', o.document_header_text, 'footer', o.document_footer_text, 'color', o.document_primary_color,
  'logo_key', (select storage_key from files where id = o.logo_file_id and status = 'ready'))`;

/** What the PDF shows. It has no cost, profit nor margin, so they cannot get there by mistake. */
export type PrintedQuote = {
  folio: string | null; issued_on: string; expires_on: string | null; validity_days: number; project_name: string; client_name: string | null;
  company: Letterhead;
  items: { name: string; unit: string; quantity: string; unit_price_cents: number; total_cents: number }[];
  rounding_cents: number; subtotal_cents: number; tax_kind: TaxKind; tax_rate: string; tax_cents: number; total_cents: number; advance_rate: string; payment_terms: string | null; notes: string | null;
};

export async function findPrintedQuote(tx: Transaction, quoteId: string): Promise<PrintedQuote | undefined> {
  const { rows } = await tx.execute<PrintedQuote>(sql`
    select q.folio, q.expires_on::text as expires_on, q.validity_days, q.project_name, c.name as client_name,
      (coalesce(q.sent_at, (select max(created_at) from quote_share_links where quote_id = q.id), q.updated_at) at time zone o.timezone)::date::text as issued_on,
      ${letterhead} as company,
      (select coalesce(json_agg(json_build_object('name', i.name, 'unit', i.unit, 'quantity', trim_scale(i.quantity)::text, 'unit_price_cents', i.unit_price_cents, 'total_cents', i.total_cents) order by i.position), '[]')
        from quote_items i where i.quote_id = q.id) as items,
      q.rounding_cents::float8 as rounding_cents, q.subtotal_cents::float8 as subtotal_cents, q.tax_kind, trim_scale(q.tax_rate)::text as tax_rate, q.tax_cents::float8 as tax_cents, q.total_cents::float8 as total_cents, trim_scale(q.advance_rate)::text as advance_rate, q.payment_terms, q.notes
    from quotes q left join clients c on c.id = q.client_id join organizations o on o.id = q.organization_id where q.id = ${quoteId}`);
  return rows[0];
}
