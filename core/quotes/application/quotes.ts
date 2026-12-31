import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { AppError } from '@/core/shared/errors';
import * as money from '@/core/shared/money';
import { authorize, reaches } from '@/core/shared/permissions';
import { taxKinds, type TaxKind } from '@/core/shared/tax-kind';
import { database, type Database } from '@/db/client';
import { clients } from '@/db/clients';
import { findOrganization } from '@/db/organizations';
import { findTracking, conceptCosts, listQuotes, quoteItems, quotes, quoteStatuses, quoteTotals, replaceQuoteItems, revokeQuoteLinks, type Quote, type QuoteFields, type QuoteItem } from '@/db/quotes';
import { createRecord, editRecord, findRecord, type Lines } from '@/db/records';
import { knownConcepts } from '@/db/templates';
import { withOrganization, type Transaction } from '@/db/tenant';
import { decimal, optional, readFields, requiredText, text } from '@/lib/server/fields';
import { readPage, toPage } from '@/lib/server/page';

const id = z.uuid().toLowerCase();
const rate = (max: number, message: string) => decimal(6, message).refine((value) => Number(value) <= max, message);
const quantity = decimal(4, 'Escribe una cantidad de hasta 4 decimales.').refine((value) => value !== '0', 'Escribe una cantidad mayor a cero.');
const item = z.strictObject({
  id,
  concept_id: id.nullable(),
  name: requiredText(200),
  category: optional(text(100)),
  unit: text(20).min(1, 'Escribe la unidad.'),
  quantity,
  quantity_is_manual: z.boolean(),
  unit_cost_cents: z.int('Escribe un costo.').nonnegative('Escribe un costo de cero o más.'),
});
const itemsOf = <T extends typeof item>(line: T) =>
  z.array(line).max(500, 'Máximo 500 conceptos.').refine((items) => new Set(items.map((one) => one.id)).size === items.length, 'Un renglón está repetido.');
const noShare = 'Escribe qué parte del costo es material, de 0 a 100 %.';
/** A screen that was already open does not send them: an edit keeps what the quote has. */
const tax = { tax_kind: z.enum(taxKinds, 'Elige el tipo de IVA.').optional(), material_share: rate(1, noShare).nullable().optional() };
const fields = {
  ...tax,
  client_id: id.nullable(),
  project_name: requiredText(200),
  location: optional(text(300)),
  surface_m2: quantity.nullable(),
  levels: z.int().min(0, 'Escribe de 0 a 200 niveles.').max(200, 'Escribe de 0 a 200 niveles.').nullable(),
  payment_terms: optional(text(500)),
  advance_rate: rate(1, 'Escribe un anticipo de 0 a 100 %.'),
  markup_rate: rate(999, 'Escribe una utilidad de cero o más.'),
  notes: optional(text(2000)),
  // A draft can be saved before it has concepts.
  items: itemsOf(item),
};
const days = z.int().min(1, 'Escribe de 1 a 365 días.').max(365, 'Escribe de 1 a 365 días.');
/** What a new quote may leave out. An edit must send everything, so nothing is erased by accident. */
const orNone = <T extends z.ZodType>(field: T) => z.preprocess((value) => value ?? null, field);
const newItem = item.extend({ concept_id: orNone(item.shape.concept_id), category: orNone(item.shape.category), quantity_is_manual: z.boolean().default(false) });
const newQuote = z.strictObject({
  id, validity_days: days.optional(), ...fields, client_id: orNone(fields.client_id), location: orNone(fields.location), surface_m2: orNone(fields.surface_m2), levels: orNone(fields.levels),
  payment_terms: orNone(fields.payment_terms), notes: orNone(fields.notes), items: itemsOf(newItem as unknown as typeof item),
});
const quoteChanges = z.strictObject({ version: z.int().positive(), validity_days: days, ...fields });
const copy = z.strictObject({ id, client_id: id.nullable() });
const unreadable = 'No pudimos leer esta lista. Vuelve a abrirla.';
const quoteQuery = z.object({ status: z.enum(['all', ...quoteStatuses], unreadable).default('all'), q: text(100).default('') });
const invalid = 'Revisa los datos de la cotización.';
type Taxed = { tax_kind: TaxKind; material_share: string | null };
type Asked = Omit<z.infer<typeof quoteChanges>, 'version'>;
type Draft = Omit<Asked, keyof Taxed> & Taxed;

/** The kind of VAT, with the share of materials that only an exempt quote has. */
function taxOf({ tax_kind, material_share }: Pick<Asked, keyof Taxed>, before?: Quote): Taxed {
  const kind = tax_kind ?? before?.tax_kind ?? 'general';
  if (kind === 'general') return { tax_kind: kind, material_share: null };
  const share = material_share === undefined ? before?.material_share : material_share;
  if (!share) throw new AppError('VALIDATION_FAILED', invalid, { material_share: noShare });
  return { tax_kind: kind, material_share: share };
}
/** The rate that a quote was calculated with. In an exempt one it is the rate of its materials. */
const rateOf = (quote: Quote) => quote.material_tax_rate ?? quote.tax_rate;

/** The server never trusts an amount of the screen: it calculates all of them again. */
function calculate({ items, ...draft }: Draft, taxRate: string, target: number | null): { quote: QuoteFields; lines: QuoteItem[] } {
  const isExempt = draft.material_share !== null;
  const burden = isExempt ? money.materialBurden(draft.material_share!, taxRate) : undefined;
  const result = money.quote(items.map((one) => ({ quantity: one.quantity, unitCost: BigInt(one.unit_cost_cents) })), draft.markup_rate, isExempt ? '0' : taxRate, target === null ? undefined : BigInt(target), burden);
  if ([result.cost, result.itemsTotal, result.total, ...result.lines.map((one) => one.unitPrice)].some((cents) => cents > BigInt(Number.MAX_SAFE_INTEGER))) throw new AppError('VALIDATION_FAILED', 'El importe es demasiado grande. Revisa cantidades y costos.');
  return {
    quote: {
      ...draft, tax_rate: isExempt ? '0' : taxRate, material_tax_rate: isExempt ? taxRate : null, target_subtotal_cents: target, cost_cents: Number(result.cost), items_cents: Number(result.itemsTotal), rounding_cents: Number(result.rounding),
      subtotal_cents: Number(result.subtotal), tax_cents: Number(result.tax), total_cents: Number(result.total),
    },
    lines: items.map((one, index) => ({ ...one, unit_price_cents: Number(result.lines[index]!.unitPrice), total_cents: Number(result.lines[index]!.total) })),
  };
}

const asText = (items: QuoteItem[]) =>
  JSON.stringify(items.map((one) => [one.id, one.concept_id, one.name, one.category, one.unit, one.quantity, one.quantity_is_manual, one.unit_cost_cents, one.unit_price_cents, one.total_cents]));
/** What the price depends on: changing it removes a price fixed from the simulator. The order does not matter. */
const priceOf = ({ markup_rate, material_share }: Pick<QuoteFields, 'markup_rate' | 'material_share'>, items: Pick<QuoteItem, 'concept_id' | 'quantity' | 'unit_cost_cents'>[]) =>
  JSON.stringify([markup_rate, material_share, items.map((one) => [one.concept_id, one.quantity, one.unit_cost_cents].join(' ')).sort()]);

const linesOf = (tx: Transaction, { organizationId, userId }: AuthContext, quoteId: string, items: QuoteItem[]): Lines => ({
  value: asText(items),
  attach: (quote) => complete(tx, quote as Quote),
  read: async () => asText(await quoteItems(tx, quoteId)),
  save: async () => {
    if (!(await replaceQuoteItems(tx, organizationId, userId, quoteId, items))) throw new AppError('IDEMPOTENCY_CONFLICT', 'Un renglón ya existe en otra cotización.');
  },
});

export async function complete(tx: Transaction, quote: Quote) {
  const { archived_at: _, created_by: __, ...shown } = quote;
  const profit = shown.subtotal_cents - shown.cost_cents;
  const margin = shown.subtotal_cents > 0 ? Number(money.marginBp(BigInt(shown.subtotal_cents), BigInt(shown.cost_cents))) : null;
  const items = await quoteItems(tx, quote.id);
  const itemsCost = items.reduce((sum, one) => sum + Number(money.mul(BigInt(one.unit_cost_cents), one.quantity)), 0);
  return { ...shown, profit_cents: profit, margin_bp: margin, material_tax_cents: shown.material_share === null ? 0 : shown.cost_cents - itemsCost, items };
}

const savedQuote = (tx: Transaction, quoteId: string) =>
  findRecord(tx, quotes, quoteId).catch((error) => { if (error instanceof AppError) return undefined; throw error; });

async function checkReferences(tx: Transaction, { client_id, items }: Pick<Draft, 'client_id' | 'items'>) {
  const wrong: Record<string, string> = {};
  if (client_id) await findRecord(tx, clients, client_id).catch((error) => { if (!(error instanceof AppError)) throw error; wrong.client_id = 'No encontramos este cliente.'; });
  const known = await knownConcepts(tx, items.flatMap(({ concept_id }) => concept_id ?? []));
  items.forEach(({ concept_id }, index) => { if (concept_id && !known.has(concept_id)) wrong[`items.${index}.concept_id`] = 'No encontramos este concepto.'; });
  if (Object.keys(wrong).length > 0) throw new AppError('VALIDATION_FAILED', invalid, wrong);
}

export async function createQuote(person: AuthContext, input: unknown, db: Database = database()) {
  authorize(person, 'quote.create');
  const { id: quoteId, validity_days, ...rest } = readFields(newQuote, input, invalid);
  return withOrganization(db, person.organizationId, async (tx) => {
    const company = await findOrganization(tx, person.organizationId);
    // Asking again compares with the VAT and validity of the first time, even if the company changed them since.
    const saved = await savedQuote(tx, quoteId);
    const draft = { ...rest, ...taxOf(rest), validity_days: validity_days ?? saved?.validity_days ?? company.quote_validity_days };
    await checkReferences(tx, draft);
    const { quote, lines } = calculate(draft, saved ? rateOf(saved as Quote) : company.tax_rate, null);
    const { record, created } = await createRecord(tx, quotes, person, quoteId, quote, `Creó la cotización ${quote.project_name}.`, linesOf(tx, person, quoteId, lines));
    return { record: await complete(tx, record as Quote), created };
  });
}

const mayChange = (person: AuthContext, { created_by }: Quote) => reaches(person, 'quote.update', { projectId: null, createdBy: created_by });

export async function getQuote(person: AuthContext, quoteId: string, db: Database = database()) {
  authorize(person, 'quote.read');
  return withOrganization(db, person.organizationId, async (tx) => {
    const quote = (await findRecord(tx, quotes, quoteId)) as Quote;
    return { ...(await complete(tx, quote)), can_update: mayChange(person, quote), tracking: await findTracking(tx, quoteId) };
  });
}

/** The quote, if this person may change it. Nobody else can until the transaction ends. */
export async function ownQuote(tx: Transaction, person: AuthContext, quoteId: string): Promise<Quote> {
  const quote = (await findRecord(tx, quotes, quoteId, true)) as Quote;
  if (!mayChange(person, quote)) throw new AppError('FORBIDDEN', 'Solo puedes editar las cotizaciones que creaste.');
  return quote;
}

export async function editQuote(person: AuthContext, quoteId: string, input: unknown, db: Database = database()) {
  authorize(person, 'quote.update');
  const { version, ...asked } = readFields(quoteChanges, input, invalid);
  return withOrganization(db, person.organizationId, async (tx) => {
    const before = await ownQuote(tx, person, quoteId);
    if (before.status !== 'draft') throw new AppError('INVALID_TRANSITION', 'Esta cotización ya no se puede editar. Duplícala para cambiarla.');
    const draft = { ...asked, ...taxOf(asked, before) };
    await checkReferences(tx, draft);
    const samePrice = priceOf(before, await quoteItems(tx, quoteId)) === priceOf(draft, draft.items);
    const { quote, lines } = calculate(draft, rateOf(before), samePrice ? before.target_subtotal_cents : null);
    const after = await editRecord(tx, quotes, person, quoteId, version, quote, `Editó la cotización ${quote.project_name}.`, linesOf(tx, person, quoteId, lines));
    if (after.version !== before.version) await revokeQuoteLinks(tx, quoteId);
    return complete(tx, after as Quote);
  });
}

/** The first page also brings the totals of the company. */
export async function getQuotes(person: AuthContext, query: URLSearchParams, db: Database = database()) {
  authorize(person, 'quote.read');
  const page = readPage(query);
  const { status, q } = readFields(quoteQuery, Object.fromEntries(query), unreadable);
  return withOrganization(db, person.organizationId, async (tx) => {
    const { data, next_cursor } = toPage(await listQuotes(tx, page, status, q), page, ({ place }) => place);
    return { data: data.map(({ place: _, ...quote }) => quote), next_cursor, ...(page.after ? {} : { totals: await quoteTotals(tx) }) };
  });
}

/** The same line of the same copy always gets the same id, so asking again does not make another copy. */
function copiedId(quoteId: string, lineId: string): string {
  const hex = createHash('sha256').update(`${quoteId}:${lineId}`).digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

type Priced = { project_name: string; price_cents: number; markup_rate: string; items: Pick<QuoteItem, 'name' | 'unit' | 'quantity' | 'unit_cost_cents'>[] };
/** A new draft with a fixed price: the lines may add up to some cents more or less, and the rounding makes up for them. */
export async function createPricedQuote(tx: Transaction, person: AuthContext, quoteId: string, { price_cents, items, ...priced }: Priced) {
  authorize(person, 'quote.create');
  const company = await findOrganization(tx, person.organizationId);
  const draft: Draft = {
    ...priced, tax_kind: 'general', material_share: null, client_id: null, location: null, surface_m2: null, levels: null, payment_terms: null, notes: null, advance_rate: '0', validity_days: company.quote_validity_days,
    items: items.map((one, index) => ({ ...one, id: copiedId(quoteId, String(index)), concept_id: null, category: null, quantity_is_manual: true })),
  };
  const { quote, lines } = calculate(draft, company.tax_rate, price_cents);
  const { record, created } = await createRecord(tx, quotes, person, quoteId, quote, `Creó la cotización ${quote.project_name} desde el simulador.`, linesOf(tx, person, quoteId, lines));
  return { record: await complete(tx, record as Quote), created };
}

/** A new draft with the same concepts at the cost that they have today in the catalogue. */
export async function duplicateQuote(person: AuthContext, sourceId: string, input: unknown, db: Database = database()) {
  authorize(person, 'quote.create');
  const { id: quoteId, client_id } = readFields(copy, input, invalid);
  return withOrganization(db, person.organizationId, async (tx) => {
    const source = (await findRecord(tx, quotes, sourceId)) as Quote;
    const items = (await quoteItems(tx, source.id)).map((one) => ({ ...one, id: copiedId(quoteId, one.id) }));
    // Asking again answers the copy already made, even if a cost changed since.
    const saved = await savedQuote(tx, quoteId);
    const lines = saved ? await quoteItems(tx, quoteId) : [];
    if (saved && saved.client_id === client_id && (lines.length === 0 || lines.some((line) => items.some(({ id: copied }) => copied === line.id)))) return { record: await complete(tx, saved as Quote), created: false };
    const costs = await conceptCosts(tx, items.flatMap(({ concept_id }) => concept_id ?? []));
    const { project_name, location, surface_m2, levels, validity_days, payment_terms, advance_rate, markup_rate, notes, tax_kind, material_share } = source;
    const draft = {
      client_id, project_name, location, surface_m2, levels, validity_days, payment_terms, advance_rate, markup_rate, notes, tax_kind, material_share,
      items: items.map(({ unit_price_cents: _, total_cents: __, ...one }) => ({ ...one, unit_cost_cents: costs.get(one.concept_id ?? '') ?? one.unit_cost_cents })),
    };
    await checkReferences(tx, draft);
    const { quote, lines: copies } = calculate(draft, (await findOrganization(tx, person.organizationId)).tax_rate, null);
    const { record, created } = await createRecord(tx, quotes, person, quoteId, quote, `Duplicó la cotización ${source.folio ?? source.project_name}.`, linesOf(tx, person, quoteId, copies));
    return { record: await complete(tx, record as Quote), created };
  });
}
