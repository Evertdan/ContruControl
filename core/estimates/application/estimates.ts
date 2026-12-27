import { z } from 'zod';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { AppError } from '@/core/shared/errors';
import { authorize, authorizeProject, permissions } from '@/core/shared/permissions';
import { database, type Database } from '@/db/client';
import { budgetedItems, estimatedMoney, estimateItems, estimates, replaceItems, type EstimateItem, type SavedEstimate } from '@/db/estimates';
import { findProject } from '@/db/projects';
import { collectedAdvance, collectedOf } from '@/db/receivables';
import { createRecord, findRecord, findRecords, type Lines } from '@/db/records';
import { withOrganization, type Transaction } from '@/db/tenant';
import { decimal, optional, readFields, text } from '@/lib/server/fields';
import { measure, pendingOf, problemOf, type MeasuredItem, type Progress } from '../domain/progress';

const invalid = 'Revisa los datos de la estimación.';
const uuid = z.uuid().toLowerCase();
const day = (message: string) => z.iso.date(message).refine((date) => date >= '2000-01-01', message);
const newEstimate = z
  .strictObject({
    id: uuid,
    project_id: z.uuid('Elige una obra.').toLowerCase(),
    issue_date: day('Elige la fecha de la estimación.'),
    due_date: day('Elige cuándo vence.'),
    notes: optional(text(2000)).default(null),
    items: z.array(z.strictObject({ budget_item_id: uuid, quantity: decimal(4, 'Escribe un avance de hasta 4 decimales.').refine((value) => value !== '0', 'Escribe un avance mayor a cero.') }))
      .min(1, 'Agrega al menos un concepto.').max(1000, 'Una estimación puede tener hasta 1,000 conceptos.'),
  })
  .refine(({ issue_date, due_date }) => due_date >= issue_date, { path: ['due_date'], message: 'El vencimiento no puede ser antes de la fecha de la estimación.' })
  .refine(({ items }) => new Set(items.map(({ budget_item_id }) => budget_item_id)).size === items.length, { path: ['items'], message: 'Un concepto está dos veces.' });

/** A resident says how much was built; what it is worth is for who runs the project. */
const seesMoney = ({ role }: AuthContext) => permissions['project.read_costs'][role] !== undefined;
export type Estimate = Partial<SavedEstimate> & Pick<SavedEstimate, 'id' | 'version' | 'status' | 'project_id'> & { items: (Partial<EstimateItem> & Progress)[] };

async function shown(tx: Transaction, person: AuthContext, saved: SavedEstimate): Promise<Estimate> {
  const items = await estimateItems(tx, saved.id);
  if (seesMoney(person)) return { ...saved, items };
  const { id, version, created_by, folio, status, status_reason, project_id, issue_date, due_date, notes } = saved;
  return { id, version, created_by, folio, status, status_reason, project_id, issue_date, due_date, notes, items: items.map(({ budget_item_id, name, unit, category, quantity }) => ({ budget_item_id, name, unit, category, quantity })) };
}

const textOf = (items: Progress[]) => JSON.stringify(items.map(({ budget_item_id, quantity }) => [budget_item_id, quantity]).sort());
const linesOf = (tx: Transaction, person: AuthContext, id: string, items: MeasuredItem[]): Lines => ({
  value: textOf(items),
  read: async () => textOf(await estimateItems(tx, id)),
  attach: async (record) => shown(tx, person, record as SavedEstimate),
  save: () => replaceItems(tx, person, id, items),
});

/** The amounts of this progress, with the project already locked. */
async function settle(tx: Transaction, project: { id: string; rounding_cents: number; tax_rate: string }, items: Progress[], amortizationRate: string, except?: string) {
  const budget = await budgetedItems(tx, project.id, except);
  const wrong = problemOf(budget, items);
  if (wrong) throw new AppError('VALIDATION_FAILED', invalid, wrong.pending === undefined ? { [`items.${wrong.index}.budget_item_id`]: 'Elige un concepto de esta obra.' } : { [`items.${wrong.index}.quantity`]: `Solo quedan ${wrong.pending} por estimar.` });
  const { amortized, rounding } = await estimatedMoney(tx, project.id, except);
  const pending = (await collectedAdvance(tx, project.id)) - amortized;
  const measured = measure(budget, items, { rounding_cents: project.rounding_cents - rounding, amortization_rate: amortizationRate, tax_rate: project.tax_rate, pending_advance: pending > 0n ? pending : 0n });
  if (!measured) throw new AppError('VALIDATION_FAILED', invalid, { items: 'El ajuste por redondeo de la cotización es mayor a este avance. Suma otro concepto.' });
  return measured;
}

/** Saves the progress as a draft. With the project locked, two that arrive together never go over the contract. */
export async function createEstimate(person: AuthContext, input: unknown, db: Database = database()): Promise<{ record: Estimate; created: boolean }> {
  authorize(person, 'estimate.create');
  const { id, items, ...asked } = readFields(newEstimate, input, invalid);
  authorizeProject(person, 'estimate.create', asked.project_id);
  const author = { organizationId: person.organizationId, userId: person.userId, projectId: asked.project_id };
  return withOrganization(db, person.organizationId, async (tx) => {
    const project = await findProject(tx, asked.project_id, true);
    const before = (await findRecords(tx, estimates, [id]))[0] as unknown as SavedEstimate | undefined;
    if (before) {
      const isSame = before.created_by === person.userId && (['project_id', 'issue_date', 'due_date', 'notes'] as const).every((name) => before[name] === asked[name]) && textOf(await estimateItems(tx, id)) === textOf(items);
      if (!isSame) throw new AppError('IDEMPOTENCY_CONFLICT', estimates.messages.duplicate);
      return { record: await shown(tx, person, before), created: false };
    }
    if (project.status !== 'active') throw new AppError('INVALID_TRANSITION', 'Esta obra está detenida. No se puede estimar.');
    const { items: lines, amounts } = await settle(tx, project, items, '0');
    const { record } = await createRecord(tx, estimates, author, id, { ...asked, ...amounts, amortization_rate: '0', tax_rate: project.tax_rate }, `Creó una estimación de ${project.name}.`, linesOf(tx, person, id, lines));
    return { record: await shown(tx, person, record as unknown as SavedEstimate), created: true };
  });
}

/** One of a project that is not of this person is the same as one that does not exist. */
export async function findVisibleEstimate(tx: Transaction, person: AuthContext, id: string, lock = false): Promise<SavedEstimate> {
  const found = (await findRecord(tx, estimates, id, lock)) as unknown as SavedEstimate;
  if (authorize(person, 'estimate.read') !== 'organization' && !person.projectIds.includes(found.project_id)) throw new AppError('NOT_FOUND', estimates.messages.missing);
  return found;
}

export async function getEstimate(person: AuthContext, id: string, db: Database = database()): Promise<Estimate> {
  authorize(person, 'estimate.read');
  return withOrganization(db, person.organizationId, async (tx) => shown(tx, person, await findVisibleEstimate(tx, person, id)));
}

/** What can still be estimated: the concepts that are not complete and, for who sees money, the contract and the advance. `except` is the draft being edited. */
export async function getEstimable(person: AuthContext, asked: string, query: URLSearchParams, db: Database = database()) {
  const projectId = asked.toLowerCase();
  authorizeProject(person, 'estimate.read', projectId);
  const { except } = readFields(z.object({ except: uuid.optional() }), Object.fromEntries(query), 'No pudimos leer el avance. Vuelve a abrirlo.');
  return withOrganization(db, person.organizationId, async (tx) => {
    const { contract_cents, advance_rate, tax_rate } = await findProject(tx, projectId);
    const open = (await budgetedItems(tx, projectId, except)).map(({ taken, ...item }) => ({ ...item, ...pendingOf({ ...item, taken }) })).filter(({ pending_quantity }) => pending_quantity !== '0');
    if (!seesMoney(person)) return { items: open.map(({ id, name, unit, category, quantity, estimated_quantity, pending_quantity }) => ({ id, name, unit, category, quantity, estimated_quantity, pending_quantity })) };
    const [collected, advance, { amortized }] = [Number(await collectedOf(tx, projectId)), Number(await collectedAdvance(tx, projectId)), await estimatedMoney(tx, projectId, except)];
    return {
      items: open, contract: { total_cents: contract_cents, collected_cents: collected, pending_cents: contract_cents - collected }, tax_rate,
      advance: { rate: advance_rate, collected_cents: advance, amortized_cents: Number(amortized), pending_cents: Math.max(0, advance - Number(amortized)) },
    };
  });
}
