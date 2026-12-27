import { z } from 'zod';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { permissions, readers, type EntityType } from '@/core/shared/permissions';
import { listActivity } from '@/db/activity';
import { database, type Database } from '@/db/client';
import { withOrganization } from '@/db/tenant';
import { readFields } from '@/lib/server/fields';
import { readPage, toPage } from '@/lib/server/page';

const filters = z.object({ user_id: z.string().min(1).max(200).optional(), project_id: z.uuid().toLowerCase().optional() });

/** What happened in the records that this person can open. Everybody can ask; the role decides what appears. */
export async function getActivity(person: AuthContext, query: URLSearchParams, db: Database = database()) {
  const page = readPage(query);
  const { user_id, project_id } = readFields(filters, Object.fromEntries(query), 'No pudimos leer esta lista. Vuelve a abrirla.');
  // A kind that the person reads only if they created it is left out: an event does not say who created its record.
  const kinds = (scope: string) => (Object.keys(readers) as EntityType[]).filter((kind) => permissions[readers[kind]][person.role] === scope);
  const filter = { everywhere: kinds('organization'), assigned: kinds('assigned'), projectIds: person.projectIds, userId: user_id, projectId: project_id };
  return withOrganization(db, person.organizationId, async (tx) => {
    const { data, next_cursor } = toPage(await listActivity(tx, page, filter), page, ({ place }) => place);
    return { data: data.map(({ place: _, ...event }) => event), next_cursor };
  });
}
