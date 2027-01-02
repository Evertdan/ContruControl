import { sql, type SQL } from 'drizzle-orm';
import type { TaxKind } from '@/core/shared/tax-kind';
import type { Page } from '@/lib/server/page';
import type { Letterhead } from '@/lib/server/pdf';
import { plain } from './clients';
import { letterhead } from './quotes';
import type { Kind } from './records';
import type { Transaction } from './tenant';

export type EstimateStatus = 'draft' | 'sent' | 'approved' | 'rejected' | 'paid' | 'cancelled';
export type EstimateFields = {
  project_id: string; issue_date: string; due_date: string; notes: string | null; rounding_cents: number; subtotal_cents: number;
  amortization_rate: string; amortization_cents: number; tax_rate: string; tax_cents: number; total_cents: number;
};
export type EstimateItem = { budget_item_id: string; name: string; unit: string; category: string; quantity: string; /** All of the concept, today. */ budget_quantity: string; unit_price_cents: number; total_cents: number };
export type SavedEstimate = EstimateFields & { id: string; version: number; created_by: string; folio: string | null; status: EstimateStatus; status_reason: string | null; tax_kind: TaxKind; signed_pdf_file_id: string | null; /** Where it is collected, once it is approved. */ receivable_id: string | null; /** Approved, not paid and late, today at the company. */ is_overdue: boolean };

const isOverdue = (one: SQL) => sql`(${one}.status = 'approved' and ${one}.due_date < (now() at time zone (select o.timezone from organizations o where o.id = ${one}.organization_id))::date)`;

export const estimates: Kind<EstimateFields> = {
  table: 'estimates',
  entityType: 'estimate',
  action: 'estimate.create',
  fields: ['project_id', 'issue_date', 'due_date', 'notes', 'rounding_cents', 'subtotal_cents', 'amortization_rate', 'amortization_cents', 'tax_rate', 'tax_cents', 'total_cents'],
  columns: sql`id, version, created_by, folio, status, status_reason, signed_pdf_file_id, project_id, issue_date::text as issue_date, due_date::text as due_date, notes, rounding_cents::float8 as rounding_cents, subtotal_cents::float8 as subtotal_cents,
    trim_scale(amortization_rate)::text as amortization_rate, amortization_cents::float8 as amortization_cents, trim_scale(tax_rate)::text as tax_rate, tax_cents::float8 as tax_cents, total_cents::float8 as total_cents, (select p.tax_kind from projects p where p.id = project_id) as tax_kind,
    (select r.id from receivables r where r.source_type = 'estimate' and r.source_id = estimates.id and r.status <> 'cancelled') as receivable_id, ${isOverdue(sql`estimates`)} as is_overdue`,
  messages: { missing: 'No encontramos esta estimación.', duplicate: 'Esa estimación ya existe con otros datos.', changed: 'Alguien cambió esta estimación. Revisa los datos actuales.' },
};

/** The concepts of an estimate, in the order of the budget. */
/** Once it was sent they say what they said then: that is what people see and sign, even if the budget changes. */
export async function estimateItems(tx: Transaction, estimateId: string): Promise<EstimateItem[]> {
  const { rows } = await tx.execute<EstimateItem>(sql`
    select i.budget_item_id, coalesce(sent.name, b.name) as name, coalesce(sent.unit, b.unit) as unit, coalesce(sent.category, c.name) as category, trim_scale(i.quantity)::text as quantity, coalesce(sent.budget_quantity, trim_scale(b.quantity)::text) as budget_quantity, i.unit_price_cents::float8 as unit_price_cents, i.total_cents::float8 as total_cents
    from estimate_items i join estimates e on e.id = i.estimate_id join budget_items b on b.id = i.budget_item_id join budget_categories c on c.id = b.budget_category_id
      left join lateral jsonb_to_recordset(e.signed_content->'items') as sent(budget_item_id uuid, name text, unit text, category text, budget_quantity text) on sent.budget_item_id = i.budget_item_id
    where i.estimate_id = ${estimateId} order by c.created_at, c.position, c.id, b.created_at, b.position, b.id`);
  return rows;
}

export async function replaceItems(tx: Transaction, { organizationId, userId }: { organizationId: string; userId: string }, estimateId: string, items: Pick<EstimateItem, 'budget_item_id' | 'quantity' | 'unit_price_cents' | 'total_cents'>[]): Promise<void> {
  await tx.execute(sql`delete from estimate_items where estimate_id = ${estimateId}`);
  await tx.execute(sql`
    insert into estimate_items (id, organization_id, created_by, estimate_id, budget_item_id, quantity, unit_price_cents, total_cents)
    select gen_random_uuid(), ${organizationId}, ${userId}, ${estimateId}, budget_item_id, quantity, unit_price_cents, total_cents
    from json_to_recordset(${JSON.stringify(items)}::json) as i (budget_item_id uuid, quantity numeric, unit_price_cents bigint, total_cents bigint)`);
}

type Budgeted = { id: string; name: string; unit: string; category: string; quantity: string; unit_price_cents: number; total_price_cents: number; taken: { quantity: string; total: string }[] };
/** Every concept of a project, with what each estimate that was not cancelled takes from it. `except` is the one being edited. */
export async function budgetedItems(tx: Transaction, projectId: string, except?: string): Promise<Budgeted[]> {
  const { rows } = await tx.execute<Budgeted>(sql`
    select b.id, b.name, b.unit, c.name as category, trim_scale(b.quantity)::text as quantity, b.unit_price_cents::float8 as unit_price_cents, b.total_price_cents::float8 as total_price_cents,
      coalesce((select json_agg(json_build_object('quantity', trim_scale(i.quantity)::text, 'total', i.total_cents::text)) from estimate_items i join estimates e on e.id = i.estimate_id
        where i.budget_item_id = b.id and e.status <> 'cancelled' and e.id is distinct from ${except ?? null}::uuid), '[]') as taken
    from budget_items b join budget_categories c on c.id = b.budget_category_id
    where b.project_id = ${projectId} order by c.created_at, c.position, c.id, b.created_at, b.position, b.id`);
  return rows;
}

/** What the estimates that were not cancelled already took from the advance and from the rounding of the quote. */
export async function estimatedMoney(tx: Transaction, projectId: string, except?: string): Promise<{ amortized: bigint; subtotal: bigint; rounding: number }> {
  const { rows } = await tx.execute<{ amortized: string; subtotal: string; rounding: number }>(sql`
    select coalesce(sum(amortization_cents), 0) as amortized, coalesce(sum(subtotal_cents), 0) as subtotal, coalesce(sum(rounding_cents), 0)::float8 as rounding
    from estimates where project_id = ${projectId} and status <> 'cancelled' and id is distinct from ${except ?? null}::uuid`);
  return { amortized: BigInt(rows[0]!.amortized), subtotal: BigInt(rows[0]!.subtotal), rounding: rows[0]!.rounding };
}

/** Why another estimate cannot take its place: the project takes no more, it has payments, or it already returns all that it is worth. */
export type RedoObstacle = 'project' | 'payments' | 'full';
/** The one that closed the contract, when none is left to save again and return an advance. */
export async function closingEstimate(tx: Transaction, projectId: string): Promise<{ id: string; folio: string; obstacle: RedoObstacle | null } | undefined> {
  const { rows } = await tx.execute<{ id: string; folio: string; obstacle: RedoObstacle | null }>(sql`
    select e.id, e.folio, case when p.status <> 'active' then 'project'
      when exists (select 1 from receivables r where r.source_type = 'estimate' and r.source_id = e.id and r.paid_cents > 0) then 'payments'
      when e.amortization_cents >= e.subtotal_cents then 'full' end as obstacle
    from estimates e join projects p on p.id = e.project_id
    where p.id = ${projectId} and e.status in ('sent', 'approved', 'paid') and not exists (select 1 from estimates o where o.project_id = p.id and o.status in ('draft', 'rejected'))
      and (select sum(subtotal_cents) from estimates o where o.project_id = p.id and o.status <> 'cancelled') >= p.contract_cents
    order by e.created_at desc, e.id limit 1`);
  return rows[0];
}

/** Whether what the estimates already took from a concept is more than this. */
export async function isBelowEstimated(tx: Transaction, itemId: string, { quantity, total_price_cents }: { quantity: string; total_price_cents: number }): Promise<boolean> {
  const { rows } = await tx.execute<{ below: boolean }>(sql`
    select coalesce(sum(i.quantity) > ${quantity}::numeric or sum(i.total_cents) > ${total_price_cents}::bigint, false) as below
    from estimate_items i join estimates e on e.id = i.estimate_id where i.budget_item_id = ${itemId} and e.status <> 'cancelled'`);
  return rows[0]!.below;
}

export type PrintedEstimate = Pick<EstimateFields, 'issue_date' | 'due_date' | 'notes' | 'rounding_cents' | 'subtotal_cents' | 'amortization_rate' | 'amortization_cents' | 'tax_rate' | 'tax_cents' | 'total_cents'> & {
  folio: string | null; project_name: string; client_name: string; company: Letterhead; timezone: string; /** Missing in what was signed before it was kept. */ tax_kind?: TaxKind;
  /** `progress` is the part of the whole concept, from 0 to 1. */
  items: (Pick<EstimateItem, 'name' | 'unit' | 'quantity' | 'unit_price_cents' | 'total_cents'> & Partial<Pick<EstimateItem, 'budget_item_id' | 'category' | 'budget_quantity'>> & { progress: string })[];
};
export type Party = 'client' | 'contractor';
export type EstimateSignature = { party: Party; signer_name: string; signed_at: string; /** At the company. */ signed_on: string; signed_time: string; signature_file_id: string; signature_key: string };
/** The signatures that still count. */
export async function signaturesOf(tx: Transaction, estimateId: string): Promise<EstimateSignature[]> {
  const { rows } = await tx.execute<EstimateSignature>(sql`
    select s.party, s.signer_name, to_char(s.signed_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as signed_at, (s.signed_at at time zone coalesce(e.signed_content->>'timezone', o.timezone))::date::text as signed_on, to_char(s.signed_at at time zone coalesce(e.signed_content->>'timezone', o.timezone), 'HH24:MI') as signed_time, s.signature_file_id, f.storage_key as signature_key
    from estimate_signatures s join estimates e on e.id = s.estimate_id join files f on f.id = s.signature_file_id join organizations o on o.id = s.organization_id where s.estimate_id = ${estimateId} and s.voided_at is null order by s.party`);
  return rows;
}

/** When it was last sent and approved, which only the activity knows. */
export async function estimateMoments(tx: Transaction, { id, project_id }: { id: string; project_id: string }): Promise<{ sent_at: string | null; approved_at: string | null }> {
  const { rows } = await tx.execute<{ sent_at: string | null; approved_at: string | null }>(sql`
    select to_char(max(created_at) filter (where action = 'estimate.send') at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as sent_at,
      to_char(max(created_at) filter (where action = 'estimate.review' and changes->'status'->>'to' in ('approved', 'paid')) at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as approved_at
    from audit_log where project_id = ${project_id} and entity_type = 'estimate' and entity_id = ${id}`);
  return rows[0]!;
}

/** What was signed, if someone signed it. */
export async function signedContent(tx: Transaction, id: string): Promise<PrintedEstimate | undefined> {
  return (await tx.execute<{ content: PrintedEstimate | null }>(sql`select signed_content as content from estimates where id = ${id}`)).rows[0]?.content ?? undefined;
}

/** Keeps what the paper says when it is sent, for whoever signs it. What was kept stays, and each call is a new version: nobody undoes a signature that they did not see. */
export async function fixContent(tx: Transaction, id: string): Promise<void> {
  const content = JSON.stringify(await findPrintedEstimate(tx, id));
  await tx.execute(sql`
    update estimates set signed_content = coalesce(signed_content, c.content), content_hash = coalesce(content_hash, encode(sha256(convert_to(c.content::text, 'UTF8')), 'hex'))
    from (select ${content}::jsonb as content) c where id = ${id}`);
}

export async function addSignature(tx: Transaction, { organizationId, userId }: { organizationId: string; userId: string }, estimateId: string, { party, signer_name, signature_file_id }: Pick<EstimateSignature, 'party' | 'signer_name' | 'signature_file_id'>): Promise<void> {
  await tx.execute(sql`
    insert into estimate_signatures (id, organization_id, created_by, estimate_id, party, signer_name, signature_file_id, content_hash)
    select gen_random_uuid(), ${organizationId}, ${userId}, id, ${party}, ${signer_name}, ${signature_file_id}, content_hash from estimates where id = ${estimateId}`);
}

export async function setSignedDocument(tx: Transaction, id: string, fileId: string): Promise<void> {
  await tx.execute(sql`update estimates set signed_pdf_file_id = ${fileId} where id = ${id}`);
}

/** Only what the paper shows, so nothing else draws it again. */
export async function findPrintedEstimate(tx: Transaction, id: string): Promise<PrintedEstimate | undefined> {
  const { rows } = await tx.execute<PrintedEstimate>(sql`
    select e.folio, p.name as project_name, c.name as client_name, ${letterhead} as company, o.timezone, e.issue_date::text as issue_date, e.due_date::text as due_date, e.notes, e.rounding_cents::float8 as rounding_cents, e.subtotal_cents::float8 as subtotal_cents,
      trim_scale(e.amortization_rate)::text as amortization_rate, e.amortization_cents::float8 as amortization_cents, p.tax_kind, trim_scale(e.tax_rate)::text as tax_rate, e.tax_cents::float8 as tax_cents, e.total_cents::float8 as total_cents,
      (select json_agg(json_build_object('budget_item_id', b.id, 'category', g.name, 'budget_quantity', trim_scale(b.quantity)::text, 'name', b.name, 'unit', b.unit, 'quantity', trim_scale(i.quantity)::text, 'progress', round(i.quantity / b.quantity, 4)::text, 'unit_price_cents', i.unit_price_cents, 'total_cents', i.total_cents) order by g.created_at, g.position, g.id, b.created_at, b.position, b.id)
        from estimate_items i join budget_items b on b.id = i.budget_item_id join budget_categories g on g.id = b.budget_category_id where i.estimate_id = e.id) as items
    from estimates e join projects p on p.id = e.project_id join clients c on c.id = p.client_id join organizations o on o.id = e.organization_id where e.id = ${id}`);
  return rows[0];
}

export async function setEstimateStatus(tx: Transaction, id: string, { status, reason, folio }: { status: EstimateStatus; reason: string | null; folio?: string }): Promise<void> {
  await tx.execute(sql`update estimates set status = ${status}, status_reason = ${reason}, folio = coalesce(folio, ${folio ?? null}) where id = ${id}`);
}

/** Nothing of what was signed counts for what is written next. */
export async function reopenEstimate(tx: Transaction, id: string): Promise<void> {
  await tx.execute(sql`update estimate_signatures set voided_at = now() where estimate_id = ${id} and voided_at is null`);
  await tx.execute(sql`update estimates set status = 'draft', status_reason = null, signed_content = null, content_hash = null, signed_pdf_file_id = null where id = ${id}`);
}

export const estimateStatuses = ['draft', 'sent', 'approved', 'rejected', 'paid', 'cancelled'] as const satisfies EstimateStatus[];
export type ListedEstimate = Pick<SavedEstimate, 'id' | 'version' | 'folio' | 'status' | 'project_id' | 'issue_date' | 'due_date' | 'total_cents' | 'is_overdue'> & { project_name: string; client_name: string };
export type EstimateFilter = { projectIds?: string[] | undefined; project_id?: string | undefined; status: 'all' | EstimateStatus; q: string };
const reached = ({ projectIds, project_id }: Pick<EstimateFilter, 'projectIds' | 'project_id'>) => sql`${projectIds ? sql`e.project_id = any(${sql.param(projectIds)}::uuid[])` : sql`true`} ${project_id ? sql`and e.project_id = ${project_id}` : sql``}`;

/** The newest first. */
export async function listEstimates(tx: Transaction, { after, limit }: Page, filter: EstimateFilter): Promise<(ListedEstimate & { place: string })[]> {
  const found = [sql`e.folio`, sql`p.name`, sql`c.name`].map((column) => sql`position(${plain(sql`${filter.q}::text`)} in ${plain(sql`coalesce(${column}, '')`)}) > 0`);
  const { rows } = await tx.execute<ListedEstimate & { place: string }>(sql`
    select e.id, e.version, e.folio, e.status, e.project_id, p.name as project_name, c.name as client_name, e.issue_date::text as issue_date, e.due_date::text as due_date, e.total_cents::float8 as total_cents,
      ${isOverdue(sql`e`)} as is_overdue, e.issue_date::text || to_char(e.created_at at time zone 'utc', ' YYYY-MM-DD HH24:MI:SS.US') as place
    from estimates e join projects p on p.id = e.project_id join clients c on c.id = p.client_id
    where ${reached(filter)} ${filter.status === 'all' ? sql`` : sql`and e.status = ${filter.status}`} ${filter.q ? sql`and (${sql.join(found, sql` or `)})` : sql``}
      ${after ? sql`and (e.issue_date::text || to_char(e.created_at at time zone 'utc', ' YYYY-MM-DD HH24:MI:SS.US'), e.id) < (${after[0]}, ${after[1]}::uuid)` : sql``}
    order by place desc, e.id desc limit ${limit + 1}`);
  return rows;
}

/** How many there are in each state, whatever the list is filtered by. */
export async function countEstimates(tx: Transaction, reach: Pick<EstimateFilter, 'projectIds' | 'project_id'>): Promise<Record<EstimateStatus, number>> {
  const { rows } = await tx.execute<{ status: EstimateStatus; count: number }>(sql`select e.status, count(*)::int as count from estimates e where ${reached(reach)} group by e.status`);
  return { draft: 0, sent: 0, approved: 0, rejected: 0, paid: 0, cancelled: 0, ...Object.fromEntries(rows.map(({ status, count }) => [status, count])) };
}

/** How many are dated in this month of the company, whatever the list is filtered by. */
export async function countThisMonth(tx: Transaction, reach: Pick<EstimateFilter, 'projectIds' | 'project_id'>): Promise<number> {
  const { rows } = await tx.execute<{ count: number }>(sql`
    select count(*)::int as count from estimates e join organizations o on o.id = e.organization_id
    where ${reached(reach)} and date_trunc('month', e.issue_date::timestamp) = date_trunc('month', now() at time zone o.timezone)`);
  return rows[0]!.count;
}
