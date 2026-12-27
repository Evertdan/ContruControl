import type { AuthContext } from '@/core/access/application/get-auth-context';
import { AppError } from '@/core/shared/errors';
import { authorize } from '@/core/shared/permissions';
import { recordChange } from '@/db/activity';
import { database, type Database } from '@/db/client';
import { hasLiveLink, markSent, quotes, type Quote } from '@/db/quotes';
import { findRecord } from '@/db/records';
import { withOrganization } from '@/db/tenant';
import { complete, ownQuote } from './quotes';

/** The person says that the message left: from here on nobody edits the quote. Confirming twice changes nothing. */
export async function sendQuote(person: AuthContext, quoteId: string, db: Database = database()) {
  authorize(person, 'quote.update');
  return withOrganization(db, person.organizationId, async (tx) => {
    const quote = await ownQuote(tx, person, quoteId);
    // The client may have answered before the person came back to confirm.
    if (['sent', 'accepted', 'rejected'].includes(quote.status)) return complete(tx, quote);
    if (quote.status !== 'draft') throw new AppError('INVALID_TRANSITION', 'Esta cotización ya no se puede enviar. Duplícala para enviarla de nuevo.');
    if (!(await hasLiveLink(tx, quoteId))) throw new AppError('INVALID_TRANSITION', 'Comparte la cotización antes de marcarla como enviada.');
    await markSent(tx, quoteId);
    await recordChange(tx, {
      organizationId: person.organizationId, userId: person.userId, action: 'quote.update', entityType: 'quote', entityId: quote.id,
      summary: `Envió la cotización ${quote.folio}.`, before: { status: 'draft' }, after: { status: 'sent' },
    });
    return complete(tx, (await findRecord(tx, quotes, quoteId)) as Quote);
  });
}
