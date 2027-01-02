import { sql } from 'drizzle-orm';
import type { Role } from '@/core/shared/permissions';
import type { Database } from './client';
import { withOrganization } from './tenant.ts';

export type OwnCompany = { id: string; name: string; role: Role; active_projects: number };

/** Where a person is an active member. It sees only their own memberships, by the policy `own_membership`. */
export const ownMemberships = (db: Pick<Database, 'transaction'>, userId: string) =>
  db.transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.user_id', ${userId}, true)`);
    return (await tx.execute<{ id: string; member_id: string; role: Role }>(sql`select organization_id as id, id as member_id, role from team_members where user_id = ${userId} and status = 'active'`)).rows;
  });

/**
 * The companies where a person works now. The rest is read inside each company, as always. `everywhere` says which roles reach all the projects.
 */
export async function ownCompanies(db: Database, userId: string, everywhere: (role: Role) => boolean): Promise<OwnCompany[]> {
  const companies: OwnCompany[] = [];
  for (const { id, member_id, role } of await ownMemberships(db, userId)) {
    const assigned = everywhere(role) ? sql`` : sql`and exists (select 1 from project_members a where a.project_id = p.id and a.team_member_id = ${member_id} and a.removed_at is null)`;
    const { rows } = await withOrganization(db, id, (tx) => tx.execute<Pick<OwnCompany, 'name' | 'active_projects'>>(sql`
      select name, (select count(*)::int from projects p where p.status = 'active' ${assigned}) as active_projects from organizations where id = ${id}`));
    if (rows[0]) companies.push({ id, role, ...rows[0] }); // it may have been erased just now
  }
  return companies.sort((a, b) => a.name.localeCompare(b.name, 'es') || a.id.localeCompare(b.id));
}
