import { z } from 'zod';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { AppError } from '@/core/shared/errors';
import { authorize, authorizeProject, permissions, reaches } from '@/core/shared/permissions';
import { recordChange } from '@/db/activity';
import { database, type Database } from '@/db/client';
import { budgetedItems, estimatedMoney, estimateItems, estimateMoments, estimates, replaceItems, signaturesOf, countEstimates, countThisMonth, estimateStatuses, listEstimates, type EstimateItem, type EstimateSignature, type SavedEstimate } from '@/db/estimates';
import { filesOf, linkPhoto, type LinkedFile } from '@/db/files';
import { findProject } from '@/db/projects';
import { collectedAdvance, collectedOf, withheldOf } from '@/db/receivables';
import { createRecord, editRecord, findRecord, findRecords, type Lines } from '@/db/records';
import { withOrganization, type Transaction } from '@/db/tenant';
import { readPage, toPage } from '@/lib/server/page';
import { decimal, optional, readFields, text } from '@/lib/server/fields';
import { measure, pendingOf, problemOf, type MeasuredItem, type Progress } from '../domain/progress';

const maxPhotos = 20;
const invalid = 'Revisa los datos de la estimación.';
const uuid = z.uuid().toLowerCase();
const day = (message: string) => z.iso.date(message).refine((date) => date >= '2000-01-01', message);
const typed = z.object({
    issue_date: day('Elige la fecha de la estimación.'),
    due_date: day('Elige cuándo vence.'),
    notes: optional(text(2000)).default(null),
    items: z.array(z.strictObject({ budget_item_id: uuid, quantity: decimal(4, 'Escribe un avance de hasta 4 decimales.').refine((value) => value !== '0', 'Escribe un avance mayor a cero.') }))
      .min(1, 'Agrega al menos un concepto.').max(1000, 'Una estimación puede tener hasta 1,000 conceptos.')
      .refine((items) => new Set(items.map(({ budget_item_id }) => budget_item_id)).size === items.length, 'Un concepto está dos veces.'),
    /** How much of the advance it returns. Without it, the rate of the contract; a resident does not choose it. */
    amortization_rate: decimal(6, 'Escribe un porcentaje de hasta 100 %.').refine((rate) => Number(rate) <= 1, 'Escribe un porcentaje de hasta 100 %.').optional(),
  });
const inOrder = ({ issue_date, due_date }: { issue_date: string; due_date: string }) => due_date >= issue_date;
const order = { path: ['due_date'], message: 'El vencimiento no puede ser antes de la fecha de la estimación.' };
const newEstimate = z.strictObject({ id: uuid, project_id: z.uuid('Elige una obra.').toLowerCase(), ...typed.shape }).refine(inOrder, order);
const changes = z.strictObject({ version: z.int().positive(), ...typed.shape, notes: optional(text(2000)).optional() }).refine(inOrder, order);

/** A resident says how much was built; what it is worth is for who runs the project. */
const seesMoney = ({ role }: AuthContext) => permissions['project.read_costs'][role] !== undefined;
export type Estimate = Partial<SavedEstimate> & Pick<SavedEstimate, 'id' | 'version' | 'status' | 'project_id'> & { items: (Partial<EstimateItem> & Progress)[]; photos: LinkedFile[]; signatures: Pick<EstimateSignature, 'party' | 'signer_name' | 'signed_at' | 'signature_file_id'>[]; sent_at: string | null; approved_at: string | null };

export async function shown(tx: Transaction, person: AuthContext, saved: SavedEstimate): Promise<Estimate> {
  const [items, photos] = [await estimateItems(tx, saved.id), await filesOf(tx, 'estimate', saved.id)];
  const signatures = (await signaturesOf(tx, saved.id)).map(({ party, signer_name, signed_at, signature_file_id }) => ({ party, signer_name, signed_at, signature_file_id }));
  const moments = saved.status === 'draft' ? { sent_at: null, approved_at: null } : await estimateMoments(tx, saved);
  if (seesMoney(person)) return { ...saved, items, photos, signatures, ...moments };
  const { id, version, created_by, folio, status, status_reason, project_id, issue_date, due_date, is_overdue, notes } = saved;
  return { id, version, created_by, folio, status, status_reason, project_id, issue_date, due_date, is_overdue, notes, photos, signatures, ...moments, items: items.map(({ budget_item_id, name, unit, category, quantity, budget_quantity }) => ({ budget_item_id, name, unit, category, quantity, budget_quantity })) };
}

const textOf = (items: Progress[]) => JSON.stringify(items.map(({ budget_item_id, quantity }) => [budget_item_id, quantity]).sort());
/** With the amounts: the same progress is worth something else when the budget changed. */
const pricedText = (items: MeasuredItem[]) => JSON.stringify(items.map(({ budget_item_id, quantity, unit_price_cents, total_cents }) => [budget_item_id, quantity, unit_price_cents, total_cents]).sort());
const linesOf = (tx: Transaction, person: AuthContext, id: string, items: MeasuredItem[]): Lines => ({
  value: pricedText(items),
  read: async () => pricedText(await estimateItems(tx, id)),
  attach: async (record) => shown(tx, person, record as SavedEstimate),
  save: () => replaceItems(tx, person, id, items),
});

/** The amounts of this progress, with the project already locked. */
async function settle(tx: Transaction, project: { id: string; contract_cents: number; rounding_cents: number; tax_rate: string }, items: Progress[], amortizationRate: string, except?: string) {
  const budget = await budgetedItems(tx, project.id, except);
  const wrong = problemOf(budget, items);
  if (wrong) throw new AppError('VALIDATION_FAILED', invalid, wrong.pending === undefined ? { [`items.${wrong.index}.budget_item_id`]: 'Elige un concepto de esta obra.' } : { [`items.${wrong.index}.quantity`]: `Solo quedan ${wrong.pending} por estimar.` });
  const { amortized, subtotal, rounding } = await estimatedMoney(tx, project.id, except);
  const pending = (await collectedAdvance(tx, project.id)) - amortized;
  const measured = measure(budget, items, { rounding_cents: project.rounding_cents - rounding, amortization_rate: amortizationRate, tax_rate: project.tax_rate, pending_advance: pending > 0n ? pending : 0n, contract_left: BigInt(project.contract_cents) - subtotal });
  if (!measured) throw new AppError('VALIDATION_FAILED', invalid, { items: 'Este avance vale menos que el ajuste por redondeo de la cotización. Júntalo con otro que siga en borrador.' });
  // The budget can grow after the contract was signed; what the client agreed to pay did not.
  if (subtotal + BigInt(measured.amounts.subtotal_cents) > BigInt(project.contract_cents)) throw new AppError('VALIDATION_FAILED', invalid, { items: 'Con este avance se cobraría más de lo contratado. Baja las cantidades.' });
  return measured;
}

/** Whether the estimates already took all the contract. */
export async function isAllEstimated(tx: Transaction, project: { id: string; contract_cents: number }): Promise<boolean> {
  return (await estimatedMoney(tx, project.id)).subtotal >= BigInt(project.contract_cents);
}

function checkRate(person: AuthContext, rate?: string) {
  if (rate !== undefined && !seesMoney(person)) throw new AppError('FORBIDDEN', 'La amortización la decide quien administra la obra.');
}

/** Saves the progress as a draft. With the project locked, two that arrive together never go over the contract. */
export async function createEstimate(person: AuthContext, input: unknown, db: Database = database()): Promise<{ record: Estimate; created: boolean }> {
  authorize(person, 'estimate.create');
  const { id, items, amortization_rate, ...asked } = readFields(newEstimate, input, invalid);
  authorizeProject(person, 'estimate.create', asked.project_id);
  checkRate(person, amortization_rate);
  const author = { organizationId: person.organizationId, userId: person.userId, projectId: asked.project_id };
  return withOrganization(db, person.organizationId, async (tx) => {
    const project = await findProject(tx, asked.project_id, true);
    const before = (await findRecords(tx, estimates, [id]))[0] as unknown as SavedEstimate | undefined;
    if (before) {
      const isSame = before.created_by === person.userId && (['project_id', 'issue_date', 'due_date', 'notes'] as const).every((name) => before[name] === asked[name]) && (amortization_rate ?? before.amortization_rate) === before.amortization_rate && textOf(await estimateItems(tx, id)) === textOf(items);
      if (!isSame) throw new AppError('IDEMPOTENCY_CONFLICT', estimates.messages.duplicate);
      return { record: await shown(tx, person, before), created: false };
    }
    if (project.status !== 'active') throw new AppError('INVALID_TRANSITION', 'Esta obra está detenida. No se puede estimar.');
    const rate = amortization_rate ?? project.advance_rate;
    const { items: lines, amounts } = await settle(tx, project, items, rate);
    const { record } = await createRecord(tx, estimates, author, id, { ...asked, ...amounts, amortization_rate: rate, tax_rate: project.tax_rate }, `Creó una estimación de ${project.name}.`, linesOf(tx, person, id, lines));
    return { record: await shown(tx, person, record as unknown as SavedEstimate), created: true };
  });
}

/** One of a project that is not of this person is the same as one that does not exist. */
export async function findVisibleEstimate(tx: Transaction, person: AuthContext, id: string, lock = false): Promise<SavedEstimate> {
  const found = (await findRecord(tx, estimates, id, lock)) as unknown as SavedEstimate;
  if (authorize(person, 'estimate.read') !== 'organization' && !person.projectIds.includes(found.project_id)) throw new AppError('NOT_FOUND', estimates.messages.missing);
  return found;
}

/** With its project locked first, like a new estimate. Nobody else can change it until the transaction ends. */
export async function lockEstimate(tx: Transaction, person: AuthContext, id: string) {
  const project = await findProject(tx, (await findVisibleEstimate(tx, person, id)).project_id, true);
  return { project, estimate: await findVisibleEstimate(tx, person, id, true) };
}

/** The estimate, if this person can still edit it. */
export async function ownDraft(tx: Transaction, person: AuthContext, id: string) {
  const { estimate: draft, project } = await lockEstimate(tx, person, id);
  if (!reaches(person, 'estimate.update', { projectId: project.id, createdBy: draft.created_by })) throw new AppError('FORBIDDEN', 'Solo puedes editar las estimaciones que creaste.');
  if (draft.status !== 'draft') throw new AppError('INVALID_TRANSITION', 'Esta estimación ya no es un borrador. No se puede editar.');
  if (project.status !== 'active') throw new AppError('INVALID_TRANSITION', 'Esta obra está detenida. No se puede estimar.');
  return { draft, project };
}

export async function editEstimate(person: AuthContext, id: string, input: unknown, db: Database = database()): Promise<Estimate> {
  authorize(person, 'estimate.update');
  const { version, items, amortization_rate, ...asked } = readFields(changes, input, invalid);
  checkRate(person, amortization_rate);
  return withOrganization(db, person.organizationId, async (tx) => {
    const { draft, project } = await ownDraft(tx, person, id);
    // Before the amounts: on old data, what is left would be explained wrong.
    if (draft.version !== version) throw new AppError('VERSION_CONFLICT', estimates.messages.changed, undefined, await shown(tx, person, draft));
    const rate = amortization_rate ?? draft.amortization_rate;
    const { items: lines, amounts } = await settle(tx, project, items, rate, draft.id);
    const author = { organizationId: person.organizationId, userId: person.userId, projectId: project.id };
    const fields = { project_id: project.id, ...asked, notes: asked.notes === undefined ? draft.notes : asked.notes, ...amounts, amortization_rate: rate, tax_rate: project.tax_rate };
    return shown(tx, person, (await editRecord(tx, estimates, author, draft.id, version, fields, `Editó una estimación de ${project.name}.`, linesOf(tx, person, draft.id, lines))) as unknown as SavedEstimate);
  });
}

/** Adds a photo of the progress that is being uploaded, while the estimate is a draft. */
export async function addEstimatePhoto(tx: Transaction, person: AuthContext, fileId: string, id: string): Promise<void> {
  authorize(person, 'estimate.update');
  const before = (await filesOf(tx, 'estimate', (await findVisibleEstimate(tx, person, id)).id)).find((photo) => photo.id === fileId);
  // It arrived before, and only the answer was lost.
  if (before && before.status !== 'failed') return;
  const { draft, project } = await ownDraft(tx, person, id);
  if ((await filesOf(tx, 'estimate', draft.id)).filter(({ status }) => status !== 'failed').length >= maxPhotos) throw new AppError('VALIDATION_FAILED', `Esta estimación ya tiene ${maxPhotos} fotos.`);
  const { organizationId, userId } = person;
  if (!(await linkPhoto(tx, { id: fileId, organizationId, createdBy: userId }, { type: 'estimate', id: draft.id }, {}))) return;
  await recordChange(tx, { organizationId, userId, projectId: project.id, action: 'estimate.create', entityType: 'estimate', entityId: draft.id, summary: `Agregó una foto a una estimación de ${project.name}.` });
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
    const { contract_cents, rounding_cents, advance_rate, tax_kind, tax_rate } = await findProject(tx, projectId);
    const open = (await budgetedItems(tx, projectId, except)).map(({ taken, ...item }) => ({ ...item, ...pendingOf({ ...item, taken }) })).filter(({ pending_quantity }) => pending_quantity !== '0');
    if (!seesMoney(person)) return { items: open.map(({ id, name, unit, category, quantity, estimated_quantity, pending_quantity }) => ({ id, name, unit, category, quantity, estimated_quantity, pending_quantity })) };
    const [withheld, withheldAdvance] = [await withheldOf(tx, projectId), await withheldOf(tx, projectId, 'advance')];
    const [settled, advance, { amortized, subtotal, rounding }] = [Number(await collectedOf(tx, projectId)), Number(await collectedAdvance(tx, projectId)), await estimatedMoney(tx, projectId, except)];
    return {
      items: open, contract: { total_cents: contract_cents, collected_cents: settled - withheld, withheld_cents: withheld, pending_cents: contract_cents - settled, estimated_cents: Number(subtotal) }, tax_kind, tax_rate, rounding_cents: rounding_cents - rounding,
      advance: { rate: advance_rate, collected_cents: advance - withheldAdvance, withheld_cents: withheldAdvance, amortized_cents: Number(amortized), pending_cents: Math.max(0, advance - Number(amortized)) },
    };
  });
}

const filters = z.object({ status: z.enum(['all', ...estimateStatuses]).default('all'), project_id: uuid.optional(), q: z.string().trim().max(100).default('') });
/** Each page also says how many there are in each state and how many are of this month. A resident gets the list without the totals. */
export async function getEstimates(person: AuthContext, query: URLSearchParams, db: Database = database()) {
  const projectIds = authorize(person, 'estimate.read') === 'organization' ? undefined : person.projectIds;
  const page = readPage(query);
  const filter = { ...readFields(filters, Object.fromEntries(query), 'No pudimos leer esta lista. Vuelve a abrirla.'), projectIds };
  return withOrganization(db, person.organizationId, async (tx) => {
    const { data, next_cursor } = toPage(await listEstimates(tx, page, filter), page, ({ place }) => place);
    return { data: data.map(({ place: _, total_cents, ...one }) => (seesMoney(person) ? { ...one, total_cents } : one)), next_cursor, counts: await countEstimates(tx, filter), this_month: await countThisMonth(tx, filter) };
  });
}
