import type { AuthContext } from '@/core/access/application/get-auth-context';
import { addDays } from '@/core/shared/dates';
import { AppError } from '@/core/shared/errors';
import { authorize } from '@/core/shared/permissions';
import { recordChange } from '@/db/activity';
import { database, type Database } from '@/db/client';
import { nextFolio } from '@/db/folios';
import { createQuoteLink, prepareShare, quoteItems, quotes, revokeQuoteLinks, todayOf, type Quote } from '@/db/quotes';
import { findRecord } from '@/db/records';
import { withOrganization } from '@/db/tenant';
import { newShareToken } from '@/lib/server/share-token';
import { complete, ownQuote } from './quotes';

const changeOf = ({ organizationId, userId }: AuthContext, entityId: string) => ({ organizationId, userId, action: 'quote.update', entityType: 'quote', entityId }) as const;

/**
 * Gives the quote its folio the first time and creates a link for the client. The quote stays as a
 * draft: the person confirms later that the message left. The token is only shown here.
 */
export async function shareQuote(person: AuthContext, quoteId: string, db: Database = database()) {
  authorize(person, 'quote.update');
  return withOrganization(db, person.organizationId, async (tx) => {
    const quote = await ownQuote(tx, person, quoteId);
    const today = await todayOf(tx, person.organizationId);
    const open = quote.status === 'draft' || (quote.status === 'sent' && quote.expires_on! >= today);
    if (!open) throw new AppError('INVALID_TRANSITION', 'Esta cotización ya no se puede compartir. Duplícala para enviarla de nuevo.');
    const missing: Record<string, string> = {};
    if (!quote.client_id) missing.client_id = 'Elige un cliente.';
    if ((await quoteItems(tx, quoteId)).length === 0) missing.items = 'Agrega al menos un concepto.';
    if (Object.keys(missing).length > 0) throw new AppError('VALIDATION_FAILED', 'Completa la cotización antes de compartirla.', missing);

    const folio = quote.folio ?? (await nextFolio(tx, person.organizationId, 'quote', today));
    // The days count from the last time a draft was shared; what was sent keeps its date.
    const expiresOn = quote.status === 'draft' ? addDays(today, quote.validity_days) : quote.expires_on!;
    if (quote.folio !== folio || quote.expires_on !== expiresOn) await prepareShare(tx, quoteId, folio, expiresOn);
    const { token, hash } = newShareToken(person.organizationId);
    await createQuoteLink(tx, person.organizationId, person.userId, quoteId, hash, expiresOn);
    await recordChange(tx, { ...changeOf(person, quote.id), summary: `Compartió la cotización ${folio}.`, before: { folio: quote.folio, expires_on: quote.expires_on }, after: { folio, expires_on: expiresOn } });
    return { token, quote: await complete(tx, (await findRecord(tx, quotes, quoteId)) as Quote) };
  });
}

/** Every link of the quote stops working. Doing it twice changes nothing. */
export async function revokeLink(person: AuthContext, quoteId: string, db: Database = database()) {
  authorize(person, 'quote.update');
  return withOrganization(db, person.organizationId, async (tx) => {
    const quote = await ownQuote(tx, person, quoteId);
    if (await revokeQuoteLinks(tx, quoteId)) await recordChange(tx, { ...changeOf(person, quote.id), summary: `Revocó el enlace de la cotización ${quote.folio}.` });
    return complete(tx, quote);
  });
}
