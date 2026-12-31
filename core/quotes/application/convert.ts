import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { stayWithinPlan } from '@/core/billing/application/subscription';
import { AppError } from '@/core/shared/errors';
import { materialBurden, mul } from '@/core/shared/money';
import { authorize } from '@/core/shared/permissions';
import { openAdvance } from '@/core/projects/application/open-advance';
import { projectMembers, projectName as name, workFields } from '@/core/projects/application/project-input';
import { recordChange } from '@/db/activity';
import { database, type Database } from '@/db/client';
import { clients, type Client } from '@/db/clients';
import { addBudget, addMembers, areInProject, createProject, findProjectOfQuote, knownMembers, type BudgetItem } from '@/db/projects';
import { quoteItems, quotes, type Quote } from '@/db/quotes';
import { findRecord } from '@/db/records';
import { withOrganization } from '@/db/tenant';
import { optional, readFields } from '@/lib/server/fields';

const work = z.strictObject({
  ...workFields,
  name: optional(name).optional(),
  members: projectMembers,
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
    if (saved) {
      // A manager only reads the projects where they are.
      if (person.role !== 'admin' && !(await areInProject(tx, saved.id, [person.memberId]))) throw new AppError('FORBIDDEN', 'Esta cotización ya tiene su obra. Pide a un Admin que te dé acceso.');
      return { record: saved, created: false };
    }
    if (quote.status !== 'accepted') throw new AppError('INVALID_TRANSITION', 'Solo una cotización aceptada se puede convertir en obra.');
    // Locked as when a project is created by hand, so nobody archives the client in between.
    const client = (await findRecord(tx, clients, quote.client_id!, true)) as Client;
    if (client.archived_at) throw new AppError('INVALID_TRANSITION', 'Este cliente está archivado. Restáuralo para crear la obra.');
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
      contract_cents: quote.subtotal_cents, rounding_cents: quote.rounding_cents, tax_kind: quote.tax_kind, tax_rate: quote.tax_rate, advance_rate: quote.advance_rate, payment_terms: quote.payment_terms,
    });
    await stayWithinPlan(tx, organizationId, 'projects');
    await addMembers(tx, owner, members);
    // The VAT of the materials of an exempt project is part of what it costs.
    const burden = quote.material_share === null ? '0' : materialBurden(quote.material_share, quote.material_tax_rate!);
    const withMaterialTax = (cost: bigint) => cost + mul(cost, burden);
    // Rounded on what the lines add up to, as in the quote: the budget costs the same to the cent.
    let soFar = 0n;
    const items = (await quoteItems(tx, quote.id)).map((item): BudgetItem => {
      const before = soFar;
      soFar += mul(BigInt(item.unit_cost_cents), item.quantity);
      return {
        category: item.category ?? 'General', name: item.name, unit: item.unit, quantity: item.quantity, unit_cost_cents: Number(withMaterialTax(BigInt(item.unit_cost_cents))), unit_price_cents: item.unit_price_cents,
        total_cost_cents: Number(withMaterialTax(soFar) - withMaterialTax(before)), total_price_cents: item.total_cents,
      };
    });
    await addBudget(tx, owner, items);
    await recordChange(tx, { ...owner, action: 'project.create', entityType: 'project', entityId: projectId, summary: `Creó la obra ${projectName} desde la cotización ${quote.folio}.` });

    await openAdvance(tx, owner, client, { name: projectName, start_date: fields.start_date, contract_cents: quote.subtotal_cents, advance_rate: quote.advance_rate, tax_rate: quote.tax_rate });
    return { record: (await findProjectOfQuote(tx, quote.id))!, created: true };
  });
}
