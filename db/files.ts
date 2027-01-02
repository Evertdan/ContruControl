import { sql } from 'drizzle-orm';
import { AppError } from '@/core/shared/errors';
import type { Action } from '@/core/shared/permissions';
import type { Transaction } from './tenant';

export type StoredFile = {
  id: string;
  createdBy: string;
  storageKey: string;
  thumbnailKey: string | null;
  name: string;
  type: string;
  size: number;
  sha256: string;
  status: 'pending' | 'ready' | 'failed';
};
export type NewFile = Omit<StoredFile, 'status' | 'thumbnailKey'> & { organizationId: string; capturedAt?: string; latitude?: number; longitude?: number };

/** Does nothing if the id exists. */
/** Whether it is new; a file already registered stays as it was. */
export async function insertFile(tx: Transaction, file: NewFile): Promise<boolean> {
  const { rowCount } = await tx.execute(sql`
    insert into files (id, organization_id, created_by, storage_key, original_name, mime_type, size_bytes, sha256, captured_at, latitude, longitude)
    values (${file.id}, ${file.organizationId}, ${file.createdBy}, ${file.storageKey}, ${file.name}, ${file.type}, ${file.size}, ${file.sha256},
      ${file.capturedAt ?? null}, ${file.latitude ?? null}, ${file.longitude ?? null})
    on conflict (id) do nothing`);
  return rowCount === 1;
}

/** One transaction at a time for each person, so requests in parallel are all counted. */
export async function countRecentFiles(tx: Transaction, createdBy: string): Promise<number> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`uploads:${createdBy}`}, 0))`);
  const { rows } = await tx.execute<{ count: number }>(sql`select count(*)::int as count from files where created_by = ${createdBy} and created_at > now() - interval '1 hour'`);
  return rows[0]!.count;
}

/** Whether the saved file is the one that is being asked for again. */
export async function isSameFile(tx: Transaction, file: NewFile): Promise<boolean> {
  const { rows } = await tx.execute(sql`
    select 1 from files where id = ${file.id} and created_by = ${file.createdBy} and original_name = ${file.name} and mime_type = ${file.type}
      and size_bytes = ${file.size} and sha256 = ${file.sha256} and captured_at is not distinct from ${file.capturedAt ?? null}::timestamptz
      and latitude is not distinct from ${file.latitude ?? null}::numeric(9,6) and longitude is not distinct from ${file.longitude ?? null}::numeric(9,6)`);
  return rows.length === 1;
}

export async function findFile(tx: Transaction, id: string): Promise<StoredFile | undefined> {
  const { rows } = await tx.execute<StoredFile>(sql`
    select id, created_by as "createdBy", storage_key as "storageKey", thumbnail_key as "thumbnailKey", original_name as name, mime_type as type, size_bytes::int as size, sha256, status
    from files where id = ${id}`);
  return rows[0];
}

type Checked = { status: StoredFile['status']; storageKey?: string; width?: number; height?: number };
/** A file that is ready never changes. Answers whether it changed. */
export async function updateFile(tx: Transaction, id: string, { status, storageKey, width, height }: Checked): Promise<boolean> {
  const { rowCount } = await tx.execute(sql`
    update files set status = ${status}, storage_key = coalesce(${storageKey ?? null}, storage_key), width = ${width ?? null}, height = ${height ?? null}
    where id = ${id} and status <> 'ready'`);
  return rowCount === 1;
}

export async function saveThumbnail(tx: Transaction, id: string, key: string) {
  await tx.execute(sql`update files set thumbnail_key = ${key} where id = ${id}`);
}

export type LinkedFile = Pick<StoredFile, 'id' | 'name' | 'type' | 'size' | 'status'> & { width: number | null; height: number | null; created_by: string; captured_at: string | null; latitude: number | null; longitude: number | null };
/** The receipts of a movement or the photos of a log. One that is still arriving from a phone is `pending`. */
export async function filesOf(tx: Transaction, entityType: 'transaction' | 'daily_log' | 'estimate' | 'material' | 'asset' | 'equipment' | 'equipment_event', id: string): Promise<LinkedFile[]> {
  const { rows } = await tx.execute<LinkedFile>(sql`
    select f.id, f.original_name as name, f.mime_type as type, f.size_bytes::int as size, f.status, f.width, f.height, f.created_by, to_char(f.captured_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as captured_at, f.latitude::float8 as latitude, f.longitude::float8 as longitude
    from file_links l join files f on f.id = l.file_id where l.entity_type = ${entityType} and l.entity_id = ${id} order by f.created_at, f.id`);
  return rows;
}

/** Links a file to a movement, and to the copy that someone made to correct it. Answers whether it is new. */
export async function linkToMovement(tx: Transaction, file: Pick<NewFile, 'id' | 'organizationId' | 'createdBy'>, id: string): Promise<boolean> {
  const { rowCount } = await tx.execute(sql`
    insert into file_links (id, organization_id, created_by, file_id, entity_type, entity_id)
    select gen_random_uuid(), ${file.organizationId}, ${file.createdBy}, ${file.id}, 'transaction', id from transactions where id = ${id} or replaces_id = ${id}
    on conflict (file_id, entity_type, entity_id) do nothing`);
  return rowCount! > 0;
}

/** Whether the file already is of another record. The copy that corrects a movement shares its receipts. */
export async function isUsedElsewhere(tx: Transaction, fileId: string, { type, id }: { type: 'transaction' | 'daily_log' | 'project' | 'estimate' | 'material' | 'asset' | 'equipment' | 'equipment_event' | 'reception' | 'estimate_document' | 'estimate_signature' | 'payroll_item'; id: string }): Promise<boolean> {
  const { rows } = await tx.execute<{ used: boolean }>(sql`
    select exists (select 1 from file_links where file_id = ${fileId} and entity_type <> ${type})
      or (exists (select 1 from file_links where file_id = ${fileId}) and not exists (select 1 from file_links where file_id = ${fileId} and entity_id = ${id}))
      or exists (select 1 from payroll_items where signature_file_id = ${fileId} and id <> ${id})
      or exists (select 1 from estimate_signatures where signature_file_id = ${fileId} and id <> ${id})
      or exists (select 1 from estimates where signed_pdf_file_id = ${fileId} and (${type} <> 'estimate_document' or id <> ${id}))
      or exists (select 1 from organizations where logo_file_id = ${fileId}) as used`);
  return rows[0]!.used;
}

/** Whether the file already belongs to that record. */
export const isLinked = async (tx: Transaction, fileId: string, recordId: string): Promise<boolean> =>
  (await tx.execute(sql`select 1 from file_links where file_id = ${fileId} and entity_id = ${recordId} limit 1`)).rowCount === 1;

/** What a photo shows, as the person tells it. */
export type PhotoDetails = { description?: string | null | undefined; place?: string | null | undefined; budget_category_id?: string | null | undefined };
/** Links a photo to a log or straight to a project. Answers whether it is new; if it was there with other details, that is a different request. */
export async function linkPhoto(tx: Transaction, file: Pick<NewFile, 'id' | 'organizationId' | 'createdBy'>, to: { type: 'daily_log' | 'project' | 'estimate' | 'material' | 'asset' | 'equipment' | 'equipment_event' | 'reception'; id: string }, { description, place, budget_category_id }: PhotoDetails): Promise<boolean> {
  const { rows } = await tx.execute<{ same: boolean }>(sql`
    select description is not distinct from ${description ?? null}::text and place is not distinct from ${place ?? null}::text and budget_category_id is not distinct from ${budget_category_id ?? null}::uuid as same
    from file_links where file_id = ${file.id} and entity_type = ${to.type} and entity_id = ${to.id}`);
  if (rows[0] && !rows[0].same) throw new AppError('IDEMPOTENCY_CONFLICT', 'Esa foto ya se guardó con otra descripción, lugar o partida.');
  if (rows[0]) return false;
  await tx.execute(sql`
    insert into file_links (id, organization_id, created_by, file_id, entity_type, entity_id, description, place, budget_category_id)
    values (gen_random_uuid(), ${file.organizationId}, ${file.createdBy}, ${file.id}, ${to.type}, ${to.id}, ${description ?? null}, ${place ?? null}, ${budget_category_id ?? null})`);
  return true;
}

/** Takes a photo off its record. The file stays saved: the activity still points to it. Answers whether it was there. */
export const unlinkPhoto = async (tx: Transaction, fileId: string, from: { type: 'equipment'; id: string }): Promise<boolean> =>
  (await tx.execute(sql`delete from file_links where file_id = ${fileId} and entity_type = ${from.type} and entity_id = ${from.id}`)).rowCount === 1;

export type FileRecord = { action: Action; projectId: string | null; createdBy: string };
/** The records that have this file, with the action that lets a person see each one. Each story adds its own. */
export async function findFileRecords(tx: Transaction, id: string): Promise<{ linked: boolean; records: FileRecord[] }> {
  const links = await tx.execute(sql`select 1 from file_links where file_id = ${id} union all select 1 from organizations where logo_file_id = ${id} union all select 1 from payroll_items where signature_file_id = ${id}
    union all select 1 from estimate_signatures where signature_file_id = ${id} union all select 1 from estimates where signed_pdf_file_id = ${id} limit 1`);
  const { rows } = await tx.execute<FileRecord>(sql`
    select r.action, r.project_id as "projectId", r.created_by as "createdBy" from file_links l
    join (
      select 'transaction' as entity_type, id, project_id, created_by, case type when 'income' then 'income.read' else 'expense.read' end as action from transactions
      union all
      select 'daily_log', id, project_id, created_by, 'daily_log.read' from daily_logs
      union all
      select 'project', id, id, created_by, 'daily_log.read' from projects
      union all
      select 'estimate', id, project_id, created_by, 'estimate.read' from estimates
      union all
      select 'material', id, null, created_by, 'material.read' from materials
      union all
      -- One in a warehouse, rented or retired is of the whole company.
      select 'asset', a.id, l.project_id, a.created_by, 'inventory.read' from assets a left join inventory_locations l on l.id = a.location_id
      union all
      select 'equipment', id, project_id, created_by, 'equipment.read' from equipment
      union all
      select 'equipment_event', f.id, e.project_id, f.created_by, 'equipment.read' from equipment_events f join equipment e on e.id = f.equipment_id
      union all
      -- What goes to a warehouse is of the whole company, like its stock.
      select 'reception', r.id, o.project_id, r.created_by, case when o.project_id is null then 'material.read' else 'order.read' end from receptions r join purchase_orders o on o.id = r.order_id
    ) r on r.entity_type = l.entity_type and r.id = l.entity_id
    where l.file_id = ${id}
    union all select 'payroll.read', p.project_id, i.created_by from payroll_items i join payroll_periods p on p.id = i.period_id where i.signature_file_id = ${id}
    union all select 'project.read_costs', project_id, created_by from estimates where signed_pdf_file_id = ${id}
    union all select 'project.read_costs', e.project_id, e.created_by from estimate_signatures s join estimates e on e.id = s.estimate_id where s.signature_file_id = ${id}
    union all select 'organization.read', null, created_by from files where id = ${id} and id in (select logo_file_id from organizations where id = files.organization_id)`);
  return { linked: links.rows.length > 0, records: rows };
}
