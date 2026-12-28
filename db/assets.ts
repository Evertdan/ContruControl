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

export type AssetEvent = {
  id: string; asset_id: string; type: 'created' | 'transferred' | 'rented' | 'returned' | 'repair' | 'retired'; to_status: AssetStatus;
  from_location_id: string | null; to_location_id: string | null; responsible_employee_id: string | null; notes: string | null;
};
export async function findAssetEvent(tx: Transaction, id: string): Promise<(AssetEvent & { created_by: string }) | undefined> {
  const { rows } = await tx.execute<AssetEvent & { created_by: string }>(sql`select id, asset_id, type, to_status, from_location_id, to_location_id, responsible_employee_id, notes, created_by from asset_events where id = ${id}`);
  return rows[0];
}
/** Saves what happened and leaves the piece as it says. False when the id is of another company, which nobody can see. */
export async function applyEvent(tx: Transaction, { organizationId, userId }: { organizationId: string; userId: string }, one: AssetEvent): Promise<boolean> {
  const { rowCount } = await tx.execute(sql`
    insert into asset_events (id, organization_id, created_by, asset_id, type, to_status, from_location_id, to_location_id, responsible_employee_id, notes)
    values (${one.id}, ${organizationId}, ${userId}, ${one.asset_id}, ${one.type}, ${one.to_status}, ${one.from_location_id}, ${one.to_location_id}, ${one.responsible_employee_id}, ${one.notes}) on conflict (id) do nothing`);
  if (rowCount === 1) await tx.execute(sql`update assets set status = ${one.to_status}, location_id = ${one.to_location_id}, responsible_employee_id = ${one.responsible_employee_id} where id = ${one.asset_id}`);
  return rowCount === 1;
}
export const setCode = async (tx: Transaction, id: string, code: string): Promise<void> => void (await tx.execute(sql`update assets set code = ${code} where id = ${id}`));
export async function firstEvent(tx: Transaction, assetId: string): Promise<AssetEvent | undefined> {
  const { rows } = await tx.execute<AssetEvent>(sql`select id, asset_id, type, to_status, from_location_id, to_location_id, responsible_employee_id, notes from asset_events where asset_id = ${assetId} and type = 'created'`);
  return rows[0];
}

export type AssetFilter = { projectIds?: string[] | undefined; id?: string; location_id?: string | undefined; status?: AssetStatus | undefined; q: string };
export type ListedAsset = Omit<Asset, 'archived_at'> & { location: string | null; location_kind: 'warehouse' | 'project' | null; responsible: string | null; /** The day of its last change. */ since: string };
/** A retired one is only there when it is asked for. `projectIds` limits the projects, not the warehouses. */
export async function listAssets(tx: Transaction, { after, limit }: Page, { projectIds, id, location_id, status, q }: AssetFilter): Promise<ListedAsset[]> {
  const found = [sql`a.name`, sql`a.code`, sql`a.serial_number`].map((column) => sql`position(${plain(sql`${q}::text`)} in ${plain(sql`coalesce(${column}, '')`)}) > 0`);
  const { rows } = await tx.execute<ListedAsset>(sql`
    select a.id, a.code, a.name, a.serial_number, a.value_cents::float8 as value_cents, a.status, a.location_id, a.responsible_employee_id, a.version, coalesce(p.name, l.name) as location, l.kind as location_kind, w.name as responsible,
      (coalesce((select max(created_at) from asset_events where asset_id = a.id), a.created_at) at time zone o.timezone)::date::text as since
    from assets a join organizations o on o.id = a.organization_id left join inventory_locations l on l.id = a.location_id left join projects p on p.id = l.project_id left join employees w on w.id = a.responsible_employee_id
    where ${projectIds ? sql`(l.project_id is null or l.project_id = any(${sql.param(projectIds)}::uuid[]))` : sql`true`} ${id ? sql`and a.id = ${id}` : status ? sql`and a.status = ${status}` : sql`and a.status <> 'retired'`}
      ${location_id ? sql`and a.location_id = ${location_id}` : sql``} ${q ? sql`and (${sql.join(found, sql` or `)})` : sql``} ${after ? sql`and (lower(a.name), a.id) > (lower(${after[0]}), ${after[1]}::uuid)` : sql``}
    order by lower(a.name), a.id limit ${limit + 1}`);
  return rows;
}

export type ShownEvent = Pick<AssetEvent, 'id' | 'type' | 'to_status' | 'notes'> & { at: string; author: string | null; from: string | null; to: string | null; responsible: string | null };
/** Everything that happened to a piece, the latest first. A project out of reach has no name. */
export async function historyOf(tx: Transaction, assetId: string, projectIds?: string[]): Promise<ShownEvent[]> {
  const { rows } = await tx.execute<ShownEvent>(sql`
    with seen as (select l.id, coalesce(p.name, l.name) as name from inventory_locations l left join projects p on p.id = l.project_id
      where ${projectIds ? sql`(p.id is null or p.id = any(${sql.param(projectIds)}::uuid[]))` : sql`true`})
    select e.id, e.type, e.to_status, e.notes, to_char(e.created_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as at, (select name from team_members t where t.user_id = e.created_by limit 1) as author, a.name as "from", b.name as "to", w.name as responsible
    from asset_events e left join seen a on a.id = e.from_location_id left join seen b on b.id = e.to_location_id left join employees w on w.id = e.responsible_employee_id
    where e.asset_id = ${assetId} order by e.created_at desc, e.id desc`);
  return rows;
}
