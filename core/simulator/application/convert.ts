import { z } from 'zod';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { createPricedQuote, getQuote } from '@/core/quotes/application/quotes';
import { AppError } from '@/core/shared/errors';
import { markupFromPrice } from '@/core/shared/money';
import { authorize } from '@/core/shared/permissions';
import { database, type Database } from '@/db/client';
import { findRecord } from '@/db/records';
import { linkQuote, simulationItems, simulations, type SavedSimulation } from '@/db/simulations';
import { withOrganization } from '@/db/tenant';
import { readFields } from '@/lib/server/fields';

const conversion = z.strictObject({ id: z.uuid().toLowerCase(), version: z.int('Vuelve a abrir la simulación.').positive() });

/** A draft quote with the price of the simulation. The margin over the sale becomes a markup over the cost, and the price does not change. */
export async function convertSimulation(person: AuthContext, simulationId: string, input: unknown, db: Database = database()) {
  authorize(person, 'simulator.write');
  authorize(person, 'quote.create');
  const { id: quoteId, version } = readFields(conversion, input, 'Revisa la simulación.');
  const answer = await withOrganization(db, person.organizationId, async (tx) => {
    const one = (await findRecord(tx, simulations, simulationId, true)) as SavedSimulation;
    // Asking again answers the same quote, even if somebody edited it since.
    if (one.quote_id === quoteId) return undefined;
    if (one.version !== version) throw new AppError('VERSION_CONFLICT', simulations.messages.changed, undefined, one);
    if (one.cost_cents === 0) throw new AppError('PRICE_BELOW_COST', 'Escribe cuánto te cuesta antes de cotizar.');
    if (one.price_cents < one.cost_cents) throw new AppError('PRICE_BELOW_COST', 'El precio es menor que el costo. Súbelo antes de cotizar.', { price_cents: 'Debe cubrir el costo.' });
    const markup = markupFromPrice(BigInt(one.price_cents), BigInt(one.cost_cents));
    if (Number(markup) > 999) throw new AppError('VALIDATION_FAILED', 'El precio es demasiado alto para este costo. Revísalo.', { price_cents: 'Revisa el precio.' });
    // Its description stays here: the client reads the notes of a quote.
    const items = (await simulationItems(tx, one.id)).map(({ description, unit, quantity, unit_cost_cents }) => ({ name: description, unit, quantity, unit_cost_cents }));
    const answer = await createPricedQuote(tx, person, quoteId, { project_name: one.name, price_cents: one.price_cents, markup_rate: markup, items });
    if (answer.created) await linkQuote(tx, one.id, quoteId);
    return answer;
  });
  return answer ?? { record: await getQuote(person, quoteId, db), created: false };
}
