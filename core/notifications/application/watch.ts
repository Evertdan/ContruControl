import { closingOf } from '@/core/account/application/closing';
import { isErasing } from '@/core/account/application/erasing';
import { watchedBy } from '@/core/dashboard/application/watched';
import { permissions } from '@/core/shared/permissions';
import { activeMembers } from '@/db/access';
import type { Database } from '@/db/client';
import { needsAttention } from '@/db/dashboard';
import { preferencesOf, saveWatched } from '@/db/notifications';
import { organizationIds } from '@/db/organizations';
import { todayOf } from '@/db/quotes';
import { withOrganization } from '@/db/tenant';
import { withContext } from '@/lib/server/log';
import { reportError } from '@/lib/server/monitor';
import { closingNotice, noticeOf } from './notice';

const watchFor = (db: Database, person: Parameters<typeof watchedBy>[0]) =>
  withOrganization(db, person.organizationId, async (tx) => {
    const today = await todayOf(tx, person.organizationId);
    const { items } = await needsAttention(tx, watchedBy(person), null);
    const { types } = await preferencesOf(tx, person.userId);
    const closing = permissions['organization.close'][person.role] && (await closingOf(tx, person.organizationId));
    const notices = items.flatMap((item) => noticeOf(item, today) ?? []).filter(({ type }) => types.some((one) => one === type));
    // With the erasing off no date is told, and the last two notices wait: they start again when it is on.
    const told = closing && (isErasing() ? closing : { ...closing, step: 'asked' as const, erases_on: null });
    await saveWatched(tx, person, told && told.closes_at ? [...notices, closingNotice(person.organizationId, told)] : notices);
  });

/**
 * Tells each person what cannot wait, once. What is no longer true is closed by itself, so a paid
 * account or an approved expense stops asking for attention. Running it again changes nothing.
 * `only` limits it to those companies.
 */
export async function watchAll(db: Database, only?: string[]): Promise<void> {
  for (const organizationId of only ?? (await organizationIds(db))) {
    await withContext({ request_id: crypto.randomUUID(), route: 'notifications.watch', organization_id: organizationId }, async () => {
      try {
        const people = await withOrganization(db, organizationId, activeMembers);
        for (const person of people) await watchFor(db, { ...person, organizationId }).catch(reportError); // nor one person the rest
      } catch (error) {
        reportError(error); // one company must not stop the others
      }
    });
  }
}
