import { AppError } from '@/core/shared/errors';
import { database, type Database } from '@/db/client';
import { findSharedQuote, markViewed, quoteItems, type SharedQuote } from '@/db/quotes';
import { withOrganization, type Transaction } from '@/db/tenant';
import { readShareToken } from '@/lib/server/share-token';
import { storage } from '@/lib/server/storage';
import type { PublicQuote } from '../domain/public-quote';

/** The same answer for every reason, so nobody learns which quotes exist. */
export const gone = () => new AppError('NOT_FOUND', 'Este enlace ya no funciona. Pide uno nuevo a la empresa que te lo envió.');

export async function shownQuote(tx: Transaction, found: SharedQuote): Promise<PublicQuote> {
  const { id, link_id: _, company_name, company_phone, logo_key, status, ...shown } = found;
  const items = await quoteItems(tx, id);
  return {
    ...shown,
    // A draft that was shared is already an offer for whoever opens the link.
    status: status === 'draft' ? 'sent' : status,
    company: { name: company_name, phone: company_phone, logo_url: logo_key ? await storage().downloadLink(logo_key, 'image/png', 'logo.png') : null },
    items: items.map(({ name, unit, quantity, unit_price_cents, total_cents }) => ({ name, unit, quantity, unit_price_cents, total_cents })),
  };
}

export async function getPublicQuote(token: string, db: Database = database()): Promise<PublicQuote> {
  const link = readShareToken(token);
  if (!link) throw gone();
  return withOrganization(db, link.organizationId, async (tx) => {
    const found = await findSharedQuote(tx, link.hash);
    if (!found) throw gone();
    await markViewed(tx, found.link_id);
    return shownQuote(tx, found);
  });
}
