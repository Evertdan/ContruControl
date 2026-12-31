import { materialBurden, mul, quote, type TemplateRule, templateQuantity } from '@/core/shared/money';
import { numberText } from '@/core/shared/number';
import { toPercent, toRate } from '@/core/shared/percent';
import type { TaxChoice, TaxKind } from '@/core/shared/tax-kind';

export type Line = {
  id: string;
  concept_id: string | null;
  name: string;
  category: string;
  unit: string;
  unit_cost_cents: number;
  /** As it is written. */
  quantity: string;
  /** Somebody wrote it: a new surface does not change it. */
  isManual: boolean;
  /** Only in the lines of a template. */
  rule?: TemplateRule;
};
export type Template = { id: string; name: string; items: (TemplateRule & { concept_id: string; name: string; category: string; unit: string; cost_cents: number })[] };
/** What a person writes while they quote, as text. The server reads it again and calculates every amount. */
/** One kept on the phone by an older version has no kind of VAT: it is general. */
export type Draft = TaxChoice & {
  id: string;
  /** Empty until it is saved for the first time. */
  version?: number;
  client?: { id: string; name: string };
  template?: { id: string; name: string };
  project_name: string;
  location: string;
  surface_m2: string;
  levels: string;
  lines: Line[];
  /** Percentages, as `25`. */
  markup: string;
  advance: string;
  payment_terms: string;
  validity_days: string;
  notes: string;
  /** Percentage of the cost, only in an exempt quote. */
  material_share?: string;
};

/** A quote as the API gives it. */
export type SavedQuote = {
  id: string; version: number; client_id: string | null; project_name: string; location: string | null; surface_m2: string | null; levels: number | null; validity_days: number;
  payment_terms: string | null; advance_rate: string; markup_rate: string; notes: string | null; tax_kind?: TaxKind; material_share?: string | null;
  items: { id: string; concept_id: string | null; name: string; category: string | null; unit: string; quantity: string; quantity_is_manual: boolean; unit_cost_cents: number; total_cents: number }[];
};

/** To go on with a saved quote. It does not keep the rules of its template: its quantities stay until somebody writes them or chooses a template. */
export const draftOf = (quote: SavedQuote, client?: Draft['client']): Draft => ({
  id: quote.id, version: quote.version, client, project_name: quote.project_name, location: quote.location ?? '', surface_m2: quote.surface_m2 ?? '', levels: String(quote.levels ?? ''),
  lines: quote.items.map(({ id, concept_id, name, category, unit, unit_cost_cents, quantity, quantity_is_manual }) => ({ id, concept_id, name, category: category ?? '', unit, unit_cost_cents, quantity, isManual: quantity_is_manual })),
  markup: toPercent(quote.markup_rate), advance: quote.advance_rate === '0' ? '' : toPercent(quote.advance_rate), payment_terms: quote.payment_terms ?? '', validity_days: String(quote.validity_days), notes: quote.notes ?? '',
  tax_kind: quote.tax_kind ?? 'general', is_kind_by_hand: true, material_share: quote.material_share ? toPercent(quote.material_share) : '',
});

/** Another quote with the same content: the one in the server stays as somebody else left it. */
export const asCopy = ({ version: _, ...draft }: Draft, newId: () => string): Draft => ({ ...draft, id: newId(), project_name: `${draft.project_name} (copia)`.slice(-200), lines: draft.lines.map((line) => ({ ...line, id: newId() })) });

export const newDraft = (id: string): Draft => ({ id, project_name: '', location: '', surface_m2: '', levels: '1', lines: [], markup: '', advance: '', payment_terms: '', validity_days: '', notes: '', tax_kind: 'general' });

/** `1,200.50` as the server reads it, or nothing when it is empty. With commas that cannot be read it goes as it was written. */
const amount = (text: string) => (text.includes(',') ? numberText(text) : text.replace(/\s/g, '')) || null;
/** What is not a number goes as it was written, so the server says it instead of saving nothing. */
const whole = (text: string) => { const value = amount(text); return value === null || Number.isNaN(Number(value)) ? value : Number(value); };

/** Adds or takes away from what is written, without going below the minimum. */
export function step(text: string, by: number, min: number): string {
  const value = Number(amount(text) ?? 0);
  return Number.isFinite(value) ? String(Math.max(min, Math.round((value + by) * 10_000) / 10_000)) : String(min);
}

/** Without a quantity while the surface or the levels cannot be read. */
function quantityOf(rule: TemplateRule, { surface_m2, levels }: Pick<Draft, 'surface_m2' | 'levels'>): string | undefined {
  const [surface, floors] = [amount(surface_m2) ?? '0', amount(levels) ?? '0'];
  return /^\d{1,12}(\.\d{1,4})?$/.test(surface) && /^\d{1,3}$/.test(floors) ? templateQuantity(rule, surface, Number(floors)) : undefined;
}

/** Changes the work. Only the quantities that nobody wrote are calculated again. */
export function withWork(draft: Draft, change: Partial<Draft>): Draft {
  const next = { ...draft, ...change };
  return { ...next, lines: next.lines.map((line) => (line.rule && !line.isManual ? { ...line, quantity: quantityOf(line.rule, next) ?? line.quantity } : line)) };
}

/** Changes the template, or leaves the quote without one. What was written or added by hand stays. */
export function withTemplate(draft: Draft, template: Template | undefined, newId: () => string): Draft {
  const kept = draft.lines.filter((line) => line.isManual || !line.rule);
  const added = (template?.items ?? []).filter(({ concept_id }) => !kept.some((line) => line.concept_id === concept_id)).map(({ concept_id, name, category, unit, cost_cents, fixed_quantity, per_m2, per_level }): Line =>
    ({ id: newId(), concept_id, name, category, unit, unit_cost_cents: cost_cents, quantity: '0', isManual: false, rule: { fixed_quantity, per_m2, per_level } }));
  return withWork(draft, { template: template && { id: template.id, name: template.name }, lines: [...kept, ...added] });
}

export const withQuantity = (draft: Draft, id: string, quantity: string): Draft =>
  ({ ...draft, lines: draft.lines.map((line) => (line.id === id ? { ...line, quantity, isManual: true } : line)) });

export const withLine = (draft: Draft, line: Line): Draft => ({ ...draft, lines: [...draft.lines, line] });
export const withoutLine = (draft: Draft, id: string): Draft => ({ ...draft, lines: draft.lines.filter((line) => line.id !== id) });

/** A preview: without one while the quantity cannot be read. */
export function costOf({ quantity, unit_cost_cents }: Line): bigint | undefined {
  try { return mul(BigInt(unit_cost_cents), String(amount(quantity) ?? '0')); } catch { return undefined; }
}
export const totalCost = ({ lines }: Draft): bigint => lines.reduce((sum, line) => sum + (costOf(line) ?? 0n), 0n);

/** Whether the part of the cost that is material can be read and is not more than the whole. */
export const hasShare = (written = ''): boolean => {
  const share = toRate(amount(written) ?? '');
  return /^\d+(\.\d+)?$/.test(share) && Number(share) <= 1;
};

/** The price as the server will calculate it, or nothing while something cannot be read. */
export function priceOf({ lines, markup, tax_kind, material_share }: Draft, taxRate: string) {
  try {
    const isExempt = tax_kind === 'exempt';
    if (isExempt && !hasShare(material_share)) return undefined;
    const burden = isExempt ? materialBurden(toRate(amount(material_share ?? '') ?? ''), taxRate) : undefined;
    return quote(lines.map(({ quantity, unit_cost_cents }) => ({ quantity: amount(quantity) ?? '0', unitCost: BigInt(unit_cost_cents) })), toRate(amount(markup) ?? ''), isExempt ? '0' : taxRate, undefined, burden);
  } catch { return undefined; }
}

export const bodyOf = (draft: Draft) => ({
  client_id: draft.client?.id ?? null, project_name: draft.project_name, location: draft.location, surface_m2: amount(draft.surface_m2), levels: whole(draft.levels),
  payment_terms: draft.payment_terms, notes: draft.notes, validity_days: whole(draft.validity_days) ?? undefined,
  advance_rate: toRate(amount(draft.advance) ?? '0'), markup_rate: toRate(amount(draft.markup) ?? ''),
  tax_kind: draft.tax_kind, material_share: draft.tax_kind === 'exempt' ? toRate(amount(draft.material_share ?? '') ?? '') || null : undefined,
  items: draft.lines.map(({ rule: _, isManual, quantity, ...line }) => ({ ...line, quantity: amount(quantity) ?? '0', quantity_is_manual: isManual })),
});
