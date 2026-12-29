import { z } from 'zod';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { AppError } from '@/core/shared/errors';
import { database, type Database } from '@/db/client';
import { countUnread, inboxViews, listNotices, markRead, noticeTypes, preferencesOf, savePreferences, type Preferences } from '@/db/notifications';
import { withOrganization } from '@/db/tenant';
import { readFields } from '@/lib/server/fields';
import { pushKey } from '@/lib/server/push';
import { readPage, toPage } from '@/lib/server/page';

// Every person of the company has their own notices and preferences: no role is needed, and nobody reads those of another.
const filters = z.object({ view: z.enum(inboxViews).default('all') });
export async function getInbox({ organizationId, userId }: AuthContext, query: URLSearchParams, db: Database = database()) {
  const page = readPage(query);
  const { view } = readFields(filters, Object.fromEntries(query), 'No pudimos leer esta lista. Vuelve a abrirla.');
  return withOrganization(db, organizationId, async (tx) => ({ ...toPage(await listNotices(tx, userId, page, view), page, ({ created_at }) => created_at), unread: await countUnread(tx, userId) }));
}

export async function readNotice({ organizationId, userId }: AuthContext, id: string, db: Database = database()) {
  return withOrganization(db, organizationId, async (tx) => {
    if (!z.uuid().safeParse(id).success || !(await markRead(tx, userId, { id }))) throw new AppError('NOT_FOUND', 'No encontramos este aviso.');
    return { unread: await countUnread(tx, userId) };
  });
}

const seen = z.strictObject({ until: z.iso.datetime('Vuelve a abrir los avisos.') });
export async function readAllNotices({ organizationId, userId }: AuthContext, input: unknown, db: Database = database()) {
  const { until } = readFields(seen, input, 'Vuelve a abrir los avisos.');
  return withOrganization(db, organizationId, async (tx) => {
    await markRead(tx, userId, { until });
    return { unread: await countUnread(tx, userId) };
  });
}

const choice = z.strictObject({ types: z.array(z.enum(noticeTypes, 'Elige un tipo de aviso.')), push: z.boolean(), email: z.boolean() }).partial();
export const getPreferences = async ({ organizationId, userId }: AuthContext, db: Database = database()): Promise<Preferences & { push_key: string | null }> => ({ ...(await withOrganization(db, organizationId, (tx) => preferencesOf(tx, userId))), push_key: pushKey() });

/** Changes only what is sent. */
export async function editPreferences({ organizationId, userId }: AuthContext, input: unknown, db: Database = database()): Promise<Preferences> {
  const { types, push, email } = readFields(choice, input, 'Revisa tus avisos.');
  return withOrganization(db, organizationId, async (tx) => {
    await savePreferences(tx, userId, { ...(types && { types: noticeTypes.filter((type) => types.includes(type)) }), push, email });
    return preferencesOf(tx, userId);
  });
}
