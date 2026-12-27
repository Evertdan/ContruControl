import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { AppError } from '@/core/shared/errors';
import * as money from '@/core/shared/money';
import { authorize } from '@/core/shared/permissions';
import { recordChange } from '@/db/activity';
import { database, type Database } from '@/db/client';
import { clients, type Client } from '@/db/clients';
import { addAdvance, addBudget, addMembers, createProject, findProjectOfQuote, knownMembers, type BudgetItem } from '@/db/projects';
import { quoteItems, quotes, type Quote } from '@/db/quotes';
import { findRecord } from '@/db/records';
import { withOrganization } from '@/db/tenant';
import { optional, readFields, requiredText, text } from '@/lib/server/fields';

const days = 'Escribe de 1 a 730 días.';
const name = text(200).min(3, 'Escribe al menos 3 letras.');
const work = z.strictObject({
  location: requiredText(300),
  start_date: z.iso.date('Elige la fecha de inicio.').refine((day) => day >= '2000-01-01', 'Revisa el año.'),
  execution_days: z.int(days).min(1, days).max(730, days),
  name: optional(name).optional(),
  members: z.array(z.uuid().toLowerCase()).max(100, 'Máximo 100 personas.').default([]),
});
const invalid = 'Revisa los datos de la obra.';

/** Creates the project, its budget and its advance from an accepted quote. Asking again answers the same project. */
export async function convertQuote(person: AuthContext, quoteId: string, input: unknown, db: Database = database()) {
  authorize(person, 'project.create');
  const fields = readFields(work, input, invalid);
  const { organizationId, userId } = person;
  return withOrganization(db, organizationId, async (tx) => {
    // The lock makes a second request wait, and then find the project of the first.
    const quote = (await findRecord(tx, quotes, quoteId, true)) as Quote;
    const saved = await findProjectOfQuote(tx, quote.id);
    if (saved) return { record: saved, created: false };
    if (quote.status !== 'accepted') throw new AppError('INVALID_TRANSITION', 'Solo una cotización aceptada se puede convertir en obra.');
    const wrong: Record<string, string> = {};
    const projectName = fields.name ?? quote.project_name;
    if (!name.safeParse(projectName).success) wrong.name = 'Escribe al menos 3 letras.';
    const members = [...new Set([...fields.members, person.memberId])];
    if ((await knownMembers(tx, members)) !== members.length) wrong.members = 'Una de las personas ya no está en tu equipo.';
    if (Object.keys(wrong).length > 0) throw new AppError('VALIDATION_FAILED', invalid, wrong);
    // An accepted quote is frozen, so its amount cannot be corrected here.
    if (quote.subtotal_cents === 0) throw new AppError('INVALID_TRANSITION', 'Una cotización sin importe no se puede convertir en obra.');

    const projectId = randomUUID();
    const owner = { organizationId, userId, projectId };
    await createProject(tx, owner, {
      client_id: quote.client_id!, quote_id: quote.id, name: projectName, location: fields.location, start_date: fields.start_date, execution_days: fields.execution_days,
      contract_cents: quote.subtotal_cents, rounding_cents: quote.rounding_cents, tax_rate: quote.tax_rate, advance_rate: quote.advance_rate, payment_terms: quote.payment_terms,
    });
    await addMembers(tx, owner, members);
    const items = (await quoteItems(tx, quote.id)).map((item): BudgetItem => ({
      category: item.category ?? 'General', name: item.name, unit: item.unit, quantity: item.quantity, unit_cost_cents: item.unit_cost_cents, unit_price_cents: item.unit_price_cents,
      total_cost_cents: Number(money.mul(BigInt(item.unit_cost_cents), item.quantity)), total_price_cents: item.total_cents,
    }));
    await addBudget(tx, owner, items);
    await recordChange(tx, { ...owner, action: 'project.create', entityType: 'project', entityId: projectId, summary: `Creó la obra ${projectName} desde la cotización ${quote.folio}.` });

    const advance = money.advance(BigInt(quote.subtotal_cents), quote.advance_rate, quote.tax_rate);
    if (advance.total > 0n) {
      const client = (await findRecord(tx, clients, quote.client_id!)) as Client;
      const receivableId = await addAdvance(tx, owner, { client_id: client.id, debtor_name: client.name, description: `Anticipo de ${projectName}`, due_date: fields.start_date, subtotal_cents: Number(advance.subtotal), tax_cents: Number(advance.tax) });
      await recordChange(tx, { ...owner, action: 'income.create', entityType: 'receivable', entityId: receivableId, summary: `Creó la cuenta por cobrar del anticipo de ${projectName}.` });
    }
    return { record: (await findProjectOfQuote(tx, quote.id))!, created: true };
  });
}
