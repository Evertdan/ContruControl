import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { z } from 'zod';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { fileServices } from '@/core/files/application/files';
import { AppError } from '@/core/shared/errors';
import { authorize } from '@/core/shared/permissions';
import { findPrintedQuote, type PrintedQuote } from '@/db/quotes';
import { addTaskOnce, type Tasks } from '@/db/tasks';
import { withOrganization } from '@/db/tenant';
import { reportError } from '@/lib/server/monitor';
import { drawQuote, layout } from './draw-quote';

/** The name says what is inside, so a change in the quote, the client or the company never opens an old PDF. */
const keyOf = (organizationId: string, quoteId: string, quote: PrintedQuote) =>
  `quotes/${organizationId}/${quoteId}/${createHash('sha256').update(JSON.stringify([layout, quote])).digest('hex')}`;

/** The address of the PDF, or nothing while the server draws it. It gives no folio: that happens when the quote is shared. */
export async function getQuotePdf(person: AuthContext, id: string, { db, storage } = fileServices()): Promise<string | undefined> {
  authorize(person, 'quote.read');
  const { organizationId } = person;
  const quoteId = id.toLowerCase();
  const quote = z.uuid().safeParse(quoteId).success && (await withOrganization(db, organizationId, (tx) => findPrintedQuote(tx, quoteId)));
  if (!quote) throw new AppError('NOT_FOUND', 'No encontramos esta cotización.');
  const key = keyOf(organizationId, quoteId, quote);
  if (await storage.has(key)) return storage.downloadLink(key, 'application/pdf', `${quote.folio ?? 'Borrador'} ${quote.project_name}.pdf`);
  await withOrganization(db, organizationId, (tx) => addTaskOnce(tx, 'quote.pdf', { organizationId, quoteId }, key));
  return undefined;
}

/** Draws the quote as it is now. Doing it again writes the same file in the same place. */
export async function makeQuotePdf({ organizationId, quoteId }: Tasks['quote.pdf'], { db, storage } = fileServices()): Promise<void> {
  const quote = await withOrganization(db, organizationId, (tx) => findPrintedQuote(tx, quoteId));
  if (!quote) return;
  const { logo_key: logoKey } = quote.company;
  const bytes = logoKey ? await storage.read(logoKey, 10 * 1024 * 1024) : undefined;
  if (logoKey && !bytes) throw new Error('The file of the logo is not there');
  // A damaged logo does not leave the company without its quotes.
  const logo = bytes && (await sharp(bytes).resize(600, 240, { fit: 'inside', withoutEnlargement: true }).png().toBuffer().catch((error) => void reportError(error)));
  await storage.write(keyOf(organizationId, quoteId, quote), await drawQuote(quote, logo ?? undefined), 'application/pdf');
}
