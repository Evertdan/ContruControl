import { sql } from 'drizzle-orm';
import type { Page } from '@/lib/server/page';
import type { Kind, Saved } from './records';
import type { Transaction } from './tenant';

export type PlaceFields = { name: string; kind: 'warehouse' | 'project' };
export type Place = Saved<PlaceFields> & { project_id: string | null };
/** Where material is delivered and kept. The place of a project is born with it, and only warehouses are edited. */
export const places: Kind<PlaceFields> = {
  table: 'inventory_locations',
  entityType: 'warehouse',
  action: 'warehouse.write',
  fields: ['name', 'kind'],
  // A project may have changed its name since.
  columns: sql.raw(`id, coalesce((select p.name from projects p where p.id = project_id), name) as name, kind, project_id, version, archived_at`),
  messages: { missing: 'No encontramos esa bodega u obra.', duplicate: 'Esa bodega ya existe con otros datos.', changed: 'Alguien cambió esta bodega. Revisa los datos actuales.' },
};

/** Until the transaction ends, nobody archives this place. */
export async function holdPlace(tx: Transaction, id: string): Promise<Place | undefined> {
  const { rows } = await tx.execute<Place>(sql`select ${places.columns} from inventory_locations where id = ${id} for share`);
  return rows[0];
}

/** Warehouses first, and then the projects that are still open. `projectIds` limits the projects, not the warehouses. */
export async function listPlaces(tx: Transaction, { after, limit }: Page, { archived, projectIds }: { archived: boolean; projectIds?: string[] | undefined }): Promise<(Place & { place: string })[]> {
  const { rows } = await tx.execute<Place & { place: string }>(sql`
    select * from (
      select l.id, coalesce(p.name, l.name) as name, l.kind, l.project_id, l.version, l.archived_at, (case l.kind when 'warehouse' then '1' else '2' end) || lower(coalesce(p.name, l.name)) as place
      from inventory_locations l left join projects p on p.id = l.project_id
      where (l.archived_at is not null) = ${archived} and (p.id is null or p.status = 'active') ${projectIds ? sql`and (p.id is null or p.id = any(${sql.param(projectIds)}::uuid[]))` : sql``}) one
    where ${after ? sql`(place, id) > (${after[0]}, ${after[1]}::uuid)` : sql`true`} order by place, id limit ${limit + 1}`);
  return rows;
}

/** What a warehouse still has: material, also when it owes it, tools, or orders on their way. */
export async function isInUse(tx: Transaction, id: string): Promise<boolean> {
  const { rows } = await tx.execute<{ used: boolean }>(sql`
    select exists (select 1 from material_stock where location_id = ${id} and quantity <> 0)
      or exists (select 1 from assets where location_id = ${id})
      or exists (select 1 from purchase_orders where location_id = ${id} and status in ('draft', 'pending_approval', 'approved', 'partial', 'rejected')) as used`);
  return rows[0]!.used;
}

const within = (projectIds?: string[]) => (projectIds ? sql`and (project_id is null or project_id = any(${sql.param(projectIds)}::uuid[]))` : sql``);
export async function placesAfter(tx: Transaction, after: string, limit: number, projectIds?: string[]): Promise<string[]> {
  const { rows } = await tx.execute<{ id: string }>(sql`select id from inventory_locations where id > ${after}::uuid ${within(projectIds)} order by id limit ${limit}`);
  return rows.map(({ id }) => id);
}
export async function readPlaces(tx: Transaction, ids: string[], projectIds?: string[]): Promise<Place[]> {
  const { rows } = await tx.execute<Place>(sql`select ${places.columns} from inventory_locations where id = any(${sql.param(ids)}::uuid[]) ${within(projectIds)}`);
  return rows;
}
export async function placesOfProjects(tx: Transaction, projectIds: string[]): Promise<string[]> {
  const { rows } = await tx.execute<{ id: string }>(sql`select id from inventory_locations where project_id = any(${sql.param(projectIds)}::uuid[])`);
  return rows.map(({ id }) => id);
}
export async function findPlace(tx: Transaction, id: string): Promise<Place | undefined> {
  const { rows } = await tx.execute<Place>(sql`select ${places.columns} from inventory_locations where id = ${id}`);
  return rows[0];
}
