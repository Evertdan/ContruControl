import { z } from 'zod';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { AppError } from '@/core/shared/errors';
import { authorize } from '@/core/shared/permissions';
import { recordChange } from '@/db/activity';
import { database, type Database } from '@/db/client';
import { findSharedQuote, quotes, saveDecision, todayOf, type Decision, type Quote } from '@/db/quotes';
import { notify } from '@/db/notifications';
import { findRecord } from '@/db/records';
import { withOrganization, type Transaction } from '@/db/tenant';
import { optional, readFields, text } from '@/lib/server/fields';
import { readShareToken } from '@/lib/server/share-token';
import type { PublicQuote } from '../domain/public-quote';
import { gone, shownQuote } from './public-quote';
import { complete, ownQuote } from './quotes';

const reasons = { price: 'Precio', time: 'Tiempo', competitor: 'Eligió a otro', other: 'Otro' } as const;
const byHand = z.discriminatedUnion('decision', [
  z.strictObject({ decision: z.literal('accepted') }),
  z.strictObject({ decision: z.literal('rejected'), reason: z.enum(Object.keys(reasons) as (keyof typeof reasons)[], 'Elige un motivo.'), note: z.preprocess((value) => value ?? null, optional(text(500))) }),
], 'Elige si la aceptó o la rechazó.');
const byClient = z.strictObject({ decision: z.enum(['accepted', 'rejected'], 'Elige una respuesta.') });
const invalid = 'Revisa la respuesta.';

/** Whoever has the link answers for the client: it is not a person of the company. */
const clientUser = 'client_link';

async function save(tx: Transaction, organizationId: string, userId: string, quote: Quote, decision: Decision) {
  await saveDecision(tx, quote.id, decision);
  const did = decision.status === 'accepted' ? 'aceptó' : 'rechazó';
  await recordChange(tx, {
    organizationId, userId, action: 'quote.update', entityType: 'quote', entityId: quote.id,
    summary: decision.source === 'manual' ? `Registró que el cliente ${did} la cotización ${quote.folio}.` : `El cliente ${did} la cotización ${quote.folio} desde el enlace.`,
    before: { status: quote.status, decision_reason: null }, after: { status: decision.status, decision_reason: decision.reason },
  });
  if (decision.source === 'client_link') {
    await notify(tx, {
      organizationId, userId: quote.created_by, type: 'approvals', severity: 'info', entityType: 'quote', entityId: quote.id, period: decision.status,
      title: decision.status === 'accepted' ? 'Cotización aceptada' : 'Cotización rechazada', body: `${quote.folio} · ${quote.project_name}`,
    });
  }
}

/** Its last day passed, even if the server has not marked it yet. */
export const hasEnded = async (tx: Transaction, organizationId: string, { status, expires_on }: Quote): Promise<boolean> =>
  status === 'expired' || (status === 'sent' && expires_on! < (await todayOf(tx, organizationId)));

/** What the client said by another way. The first answer stays: repeating it changes nothing. */
export async function decideQuote(person: AuthContext, quoteId: string, input: unknown, db: Database = database()) {
  authorize(person, 'quote.update');
  const answer = readFields(byHand, input, invalid);
  return withOrganization(db, person.organizationId, async (tx) => {
    const quote = await ownQuote(tx, person, quoteId);
    if (quote.status === answer.decision) return complete(tx, quote);
    const late = await hasEnded(tx, person.organizationId, quote);
    if (late && answer.decision === 'rejected') throw new AppError('INVALID_TRANSITION', 'Esta cotización ya venció. Solo se puede marcar como aceptada.');
    if (quote.status !== 'sent' && !late) throw new AppError('INVALID_TRANSITION', quote.status === 'draft' ? 'Confirma primero que la enviaste.' : 'Esta cotización ya tiene una respuesta o se canceló.');
    const reason = answer.decision === 'rejected' ? [reasons[answer.reason], answer.note].filter(Boolean).join(': ') : null;
    await save(tx, person.organizationId, person.userId, quote, { status: answer.decision, source: 'manual', reason });
    return complete(tx, (await findRecord(tx, quotes, quoteId)) as Quote);
  });
}

/** The client answers from the link. An answer also proves that a draft arrived. */
export async function answerQuote(token: string, input: unknown, db: Database = database()): Promise<PublicQuote> {
  const link = readShareToken(token);
  if (!link) throw gone();
  const { decision } = readFields(byClient, input, invalid);
  return withOrganization(db, link.organizationId, async (tx) => {
    const found = await findSharedQuote(tx, link.hash);
    if (!found) throw gone();
    const quote = (await findRecord(tx, quotes, found.id, true)) as Quote;
    // Somebody may have edited or cancelled it while we waited: the client answers only what they saw.
    if (!(await findSharedQuote(tx, link.hash))) throw gone();
    if (quote.status !== decision) {
      if (await hasEnded(tx, link.organizationId, quote)) throw gone();
      if (quote.status !== 'draft' && quote.status !== 'sent') throw new AppError('INVALID_TRANSITION', 'Esta cotización ya tiene una respuesta. Llama a la empresa si quieres cambiarla.');
      await save(tx, link.organizationId, clientUser, quote, { status: decision, source: 'client_link', reason: null });
    }
    return shownQuote(tx, (await findSharedQuote(tx, link.hash))!);
  });
}
