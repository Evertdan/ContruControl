import { z } from 'zod';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { AppError } from '@/core/shared/errors';
import { authorize } from '@/core/shared/permissions';
import { recordChange } from '@/db/activity';
import { database, type Database } from '@/db/client';
import { markCancelled, quotes, revokeQuoteLinks, type Quote } from '@/db/quotes';
import { findRecord } from '@/db/records';
import { withOrganization } from '@/db/tenant';
import { readFields, text } from '@/lib/server/fields';
import { hasEnded } from './decide';
import { complete, ownQuote } from './quotes';

const cancellation = z.strictObject({ reason: text(500).min(3, 'Escribe por qué la cancelas.') });

/** Ends a quote that nobody answered, even a draft without folio. Its links stop working. Cancelling twice changes nothing. */
export async function cancelQuote(person: AuthContext, quoteId: string, input: unknown, db: Database = database()) {
  authorize(person, 'quote.update');
  const { reason } = readFields(cancellation, input, 'Revisa el motivo.');
  return withOrganization(db, person.organizationId, async (tx) => {
    const quote = await ownQuote(tx, person, quoteId);
    if (quote.status === 'cancelled') return complete(tx, quote);
    if ((quote.status !== 'draft' && quote.status !== 'sent') || (await hasEnded(tx, person.organizationId, quote))) throw new AppError('INVALID_TRANSITION', 'Esta cotización ya no se puede cancelar: venció o ya tiene una respuesta.');
    await markCancelled(tx, quoteId);
    await revokeQuoteLinks(tx, quoteId);
    await recordChange(tx, {
      organizationId: person.organizationId, userId: person.userId, action: 'quote.update', entityType: 'quote', entityId: quote.id,
      summary: `Canceló la cotización ${quote.folio ?? quote.project_name}.`, before: { status: quote.status, reason: null }, after: { status: 'cancelled', reason },
    });
    return complete(tx, (await findRecord(tx, quotes, quoteId)) as Quote);
  });
}
