import { AppError } from '@/core/shared/errors';
import { database, type Database } from '@/db/client';
import { findSharedQuote, markViewed, quoteItems } from '@/db/quotes';
import { withOrganization } from '@/db/tenant';
import { readShareToken } from '@/lib/server/share-token';
import type { PublicQuote } from '../domain/public-quote';

/** The same answer for every reason, so nobody learns which quotes exist. */
const gone = () => new AppError('NOT_FOUND', 'Este enlace ya no funciona. Pide uno nuevo a la empresa que te lo envió.');

export async function getPublicQuote(token: string, db: Database = database()): Promise<PublicQuote> {
  const link = readShareToken(token);
  if (!link) throw gone();
  return withOrganization(db, link.organizationId, async (tx) => {
    const found = await findSharedQuote(tx, link.hash);
    if (!found) throw gone();
    const { id, link_id, company_name, company_phone, status, ...shown } = found;
    await markViewed(tx, link_id);
    const items = await quoteItems(tx, id);
    return {
      ...shown,
      // A draft that was shared is already an offer for whoever opens the link.
      status: status === 'draft' ? 'sent' : status,
      company: { name: company_name, phone: company_phone, logo_url: null },
      items: items.map(({ name, unit, quantity, unit_price_cents, total_cents }) => ({ name, unit, quantity, unit_price_cents, total_cents })),
    };
  });
}
