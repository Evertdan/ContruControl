import { sql } from 'drizzle-orm';
import type { Page } from '@/lib/server/page';
import { plain } from './clients';
import type { Kind, Saved } from './records';
import type { Transaction } from './tenant';

export type AssetStatus = 'available' | 'in_use' | 'in_transit' | 'rented' | 'in_repair' | 'retired';
export type AssetFields = { name: string; serial_number: string | null; value_cents: number };
export type Asset = Saved<AssetFields> & { code: string; status: AssetStatus; location_id: string | null; responsible_employee_id: string | null };
/** Each piece is a record, so it cannot be in two places. */
export const assets: Kind<AssetFields> = {
  table: 'assets',
  entityType: 'asset',
  action: 'inventory.adjust',
  fields: ['name', 'serial_number', 'value_cents'],
  columns: sql.raw('id, code, name, serial_number, value_cents::float8 as value_cents, status, location_id, responsible_employee_id, version, null::timestamptz as archived_at'),
  messages: { missing: 'No encontramos esta herramienta.', duplicate: 'Esa herramienta ya existe con otros datos.', changed: 'Alguien cambió esta herramienta. Revisa los datos actuales.' },
};

/** The pieces are numbered from 1 in each company, without a year: they last more than one. */
export async function nextCode(tx: Transaction, organizationId: string): Promise<string> {
  const { rows } = await tx.execute<{ last_value: number }>(sql`
    insert into folio_counters (organization_id, prefix, year, last_value) values (${organizationId}, 'HER', 0, 1)
    on conflict (organization_id, prefix, year) do update set last_value = folio_counters.last_value + 1 returning last_value`);
  return `HER-${String(rows[0]!.last_value).padStart(4, '0')}`;
}

export type RetireReason = 'wear' | 'breakage' | 'theft' | 'sale' | 'other';
export type AssetEvent = {
  id: string; asset_id: string; type: 'created' | 'transferred' | 'rented' | 'returned' | 'repair' | 'retired'; to_status: AssetStatus;
  from_location_id: string | null; to_location_id: string | null; responsible_employee_id: string | null; notes: string | null; retire_reason?: RetireReason | null;
};
export async function findAssetEvent(tx: Transaction, id: string): Promise<(AssetEvent & { created_by: string }) | undefined> {
  const { rows } = await tx.execute<AssetEvent & { created_by: string }>(sql`select id, asset_id, type, to_status, from_location_id, to_location_id, responsible_employee_id, notes, retire_reason, created_by from asset_events where id = ${id}`);
  return rows[0];
}
/** Saves what happened and leaves the piece as it says. Nobody has one that was retired: there the person is who answers for it. False when the id is of another company, which nobody can see. */
export async function applyEvent(tx: Transaction, { organizationId, userId }: { organizationId: string; userId: string }, one: AssetEvent): Promise<boolean> {
  const { rowCount } = await tx.execute(sql`
    insert into asset_events (id, organization_id, created_by, asset_id, type, to_status, from_location_id, to_location_id, responsible_employee_id, notes, retire_reason)
    values (${one.id}, ${organizationId}, ${userId}, ${one.asset_id}, ${one.type}, ${one.to_status}, ${one.from_location_id}, ${one.to_location_id}, ${one.responsible_employee_id}, ${one.notes}, ${one.retire_reason ?? null}) on conflict (id) do nothing`);
  if (rowCount === 1) await tx.execute(sql`update assets set status = ${one.to_status}, location_id = ${one.to_location_id}, responsible_employee_id = ${one.to_status === 'retired' ? null : one.responsible_employee_id} where id = ${one.asset_id}`);
  return rowCount === 1;
}
export const setCode = async (tx: Transaction, id: string, code: string): Promise<void> => void (await tx.execute(sql`update assets set code = ${code} where id = ${id}`));
export async function firstEvent(tx: Transaction, assetId: string): Promise<AssetEvent | undefined> {
  const { rows } = await tx.execute<AssetEvent>(sql`select id, asset_id, type, to_status, from_location_id, to_location_id, responsible_employee_id, notes from asset_events where asset_id = ${assetId} and type = 'created'`);
  return rows[0];
}

export type AssetFilter = { projectIds?: string[] | undefined; id?: string; location_id?: string | undefined; status?: AssetStatus | undefined; late?: boolean; q: string };
export type ListedAsset = Omit<Asset, 'archived_at'> & { /** The first of its photos that is ready. */ photo_id: string | null; location: string | null; location_kind: 'warehouse' | 'project' | null; responsible: string | null; /** The day of its last change. */ since: string; rental: ShownRental | null };
/** The rental that is open now. */
export type ShownRental = RentalFields & { id: string; is_late: boolean; receivable_id: string; is_cancelled: boolean; total_cents: number; pending_cents: number };
/** A retired one is only there when it is asked for. `projectIds` limits the projects, not the warehouses. */
export async function listAssets(tx: Transaction, { after, limit }: Page, { projectIds, id, location_id, status, late, q }: AssetFilter): Promise<ListedAsset[]> {
  const found = [sql`a.name`, sql`a.code`, sql`a.serial_number`].map((column) => sql`position(${plain(sql`${q}::text`)} in ${plain(sql`coalesce(${column}, '')`)}) > 0`);
  const { rows } = await tx.execute<ListedAsset>(sql`
    select a.id, a.code, a.name, a.serial_number, a.value_cents::float8 as value_cents, a.status, a.location_id, a.responsible_employee_id, a.version, coalesce(p.name, l.name) as location, l.kind as location_kind, w.name as responsible,
      (coalesce((select max(created_at) from asset_events where asset_id = a.id), a.created_at) at time zone o.timezone)::date::text as since, r.shown as rental,
      (select f.id from file_links k join files f on f.id = k.file_id where k.entity_type = 'asset' and k.entity_id = a.id and f.status = 'ready' order by f.created_at, f.id limit 1) as photo_id
    from assets a join organizations o on o.id = a.organization_id left join inventory_locations l on l.id = a.location_id left join projects p on p.id = l.project_id left join employees w on w.id = a.responsible_employee_id
      left join lateral (select r.expected_return_on < (now() at time zone o.timezone)::date as is_late, json_build_object('id', r.id, 'renter_name', r.renter_name, 'rate_period', r.rate_period, 'rate_cents', r.rate_cents, 'starts_on', r.starts_on, 'expected_return_on', r.expected_return_on,
        'is_late', r.expected_return_on < (now() at time zone o.timezone)::date, 'receivable_id', c.id, 'is_cancelled', c.status = 'cancelled', 'total_cents', c.total_cents, 'pending_cents', case c.status when 'cancelled' then 0 else c.total_cents - c.paid_cents end) as shown
        from asset_rentals r join receivables c on c.source_type = 'asset_rental' and c.source_id = r.id where r.asset_id = a.id and r.returned_on is null) r on true
    where ${projectIds ? sql`(l.project_id is null or l.project_id = any(${sql.param(projectIds)}::uuid[]))` : sql`true`} ${id ? sql`and a.id = ${id}` : status ? sql`and a.status = ${status}` : sql`and a.status <> 'retired'`}
      ${late ? sql`and r.is_late` : sql``} ${location_id ? sql`and a.location_id = ${location_id}` : sql``} ${q ? sql`and (${sql.join(found, sql` or `)})` : sql``} ${after ? sql`and (lower(a.name), a.id) > (lower(${after[0]}), ${after[1]}::uuid)` : sql``}
    order by lower(a.name), a.id limit ${limit + 1}`);
  return rows;
}

export type ShownEvent = Pick<AssetEvent, 'id' | 'type' | 'to_status' | 'notes'> & { retire_reason: RetireReason | null } & { at: string; author: string | null; from: string | null; to: string | null; responsible: string | null };
/** Everything that happened to a piece, the latest first. Of a project out of reach, neither its name nor what was written there. */
export async function historyOf(tx: Transaction, assetId: string, projectIds?: string[]): Promise<ShownEvent[]> {
  const isSeen = sql`((e.from_location_id is null or a.id is not null) and (e.to_location_id is null or b.id is not null))`;
  const { rows } = await tx.execute<ShownEvent>(sql`
    with seen as (select l.id, coalesce(p.name, l.name) as name from inventory_locations l left join projects p on p.id = l.project_id
      where ${projectIds ? sql`(p.id is null or p.id = any(${sql.param(projectIds)}::uuid[]))` : sql`true`})
    select e.id, e.type, e.to_status, case when ${isSeen} then e.notes end as notes, e.retire_reason, to_char(e.created_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as at, (select name from team_members t where t.user_id = e.created_by limit 1) as author, a.name as "from", b.name as "to", case when ${isSeen} then w.name end as responsible
    from asset_events e left join seen a on a.id = e.from_location_id left join seen b on b.id = e.to_location_id left join employees w on w.id = e.responsible_employee_id
    where e.asset_id = ${assetId} order by e.created_at desc, e.id desc`);
  return rows;
}

export type RentalFields = { renter_name: string; rate_period: 'day' | 'week' | 'month'; rate_cents: number; starts_on: string; expected_return_on: string };
export type Rental = RentalFields & { id: string; asset_id: string; returned_on: string | null; receivable_id: string; due_date: string; total_cents: number; tax_cents: number; created_by: string };
const rentalColumns = sql`r.id, r.asset_id, r.renter_name, r.rate_period, r.rate_cents::float8 as rate_cents, r.starts_on::text as starts_on, r.expected_return_on::text as expected_return_on, r.returned_on::text as returned_on, r.created_by,
  c.id as receivable_id, c.due_date::text as due_date, c.total_cents::float8 as total_cents, c.tax_cents::float8 as tax_cents`;
export async function findRental(tx: Transaction, id: string): Promise<Rental | undefined> {
  const { rows } = await tx.execute<Rental>(sql`select ${rentalColumns} from asset_rentals r join receivables c on c.source_type = 'asset_rental' and c.source_id = r.id where r.id = ${id}`);
  return rows[0];
}
type Owner = { organizationId: string; userId: string };
type RentalAccount = { id: string; source_id: string; debtor_name: string; description: string; due_date: string; total_cents: number; tax_cents: number };
/** What will be collected for a rental, or for its late return: its source is the rental or that return, so each one is charged once. False when it already was. */
export const addRentalAccount = async (tx: Transaction, { organizationId, userId }: Owner, one: RentalAccount): Promise<boolean> =>
  (await tx.execute(sql`
    insert into receivables (id, organization_id, created_by, debtor_name, source_type, source_id, description, due_date, subtotal_cents, tax_cents, total_cents)
    values (${one.id}, ${organizationId}, ${userId}, ${one.debtor_name}, 'asset_rental', ${one.source_id}, ${one.description}, ${one.due_date}, ${one.total_cents - one.tax_cents}, ${one.tax_cents}, ${one.total_cents}) on conflict (source_type, source_id) do nothing`)).rowCount === 1;
/** What a return charged for coming back late. */
export async function extraOf(tx: Transaction, eventId: string): Promise<number | undefined> {
  const { rows } = await tx.execute<{ total: number }>(sql`select total_cents::float8 as total from receivables where source_type = 'asset_rental' and source_id = ${eventId}`);
  return rows[0]?.total;
}
/** Rents a piece. False when the id is of another company, which nobody can see. */
export async function addRental(tx: Transaction, { organizationId, userId }: Owner, one: RentalFields & { id: string; asset_id: string }): Promise<boolean> {
  const { rowCount } = await tx.execute(sql`
    insert into asset_rentals (id, organization_id, created_by, asset_id, renter_name, rate_period, rate_cents, starts_on, expected_return_on)
    values (${one.id}, ${organizationId}, ${userId}, ${one.asset_id}, ${one.renter_name}, ${one.rate_period}, ${one.rate_cents}, ${one.starts_on}, ${one.expected_return_on}) on conflict (id) do nothing`);
  return rowCount === 1;
}
/** The open rental of a piece, with its own account. */
export async function openRental(tx: Transaction, assetId: string): Promise<Rental | undefined> {
  const { rows } = await tx.execute<Rental>(sql`select ${rentalColumns} from asset_rentals r join receivables c on c.source_type = 'asset_rental' and c.source_id = r.id where r.asset_id = ${assetId} and r.returned_on is null`);
  return rows[0];
}
/** The last day that a piece was with somebody who rented it. */
export async function lastReturn(tx: Transaction, assetId: string): Promise<string | null> {
  const { rows } = await tx.execute<{ day: string | null }>(sql`select max(returned_on)::text as day from asset_rentals where asset_id = ${assetId}`);
  return rows[0]!.day;
}
export const endRental = async (tx: Transaction, id: string, day: string): Promise<void> => void (await tx.execute(sql`update asset_rentals set returned_on = ${day} where id = ${id}`));
/** The day that a return registered. Its event and the end of its rental are saved together, at the same instant. */
export async function dayOfReturn(tx: Transaction, eventId: string): Promise<string | undefined> {
  const { rows } = await tx.execute<{ day: string }>(sql`select r.returned_on::text as day from asset_events e join asset_rentals r on r.asset_id = e.asset_id and r.updated_at = e.created_at where e.id = ${eventId}`);
  return rows[0]?.day;
}
