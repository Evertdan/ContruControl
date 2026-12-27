import { recordChange } from '@/db/activity';
import type { Database } from '@/db/client';
import { organizationIds } from '@/db/organizations';
import { expireQuotes } from '@/db/quotes';
import { withOrganization } from '@/db/tenant';
import { withContext } from '@/lib/server/log';
import { reportError } from '@/lib/server/monitor';

/** Nobody did it: the day ended. */
const systemUser = 'system';

/** Ends the sent quotes whose last day already passed where each company is. Running it again finds nothing to do. */
export async function expireAllQuotes(db: Database): Promise<void> {
  for (const organizationId of await organizationIds(db)) {
    await withContext({ request_id: crypto.randomUUID(), route: 'quotes.expire', organization_id: organizationId }, async () => {
      try {
        await withOrganization(db, organizationId, async (tx) => {
          for (const { id, folio } of await expireQuotes(tx, organizationId)) {
            await recordChange(tx, { organizationId, userId: systemUser, action: 'quote.update', entityType: 'quote', entityId: id, summary: `Venció la cotización ${folio}.`, before: { status: 'sent' }, after: { status: 'expired' } });
          }
        });
      } catch (error) {
        reportError(error); // one company must not stop the others
      }
    });
  }
}
