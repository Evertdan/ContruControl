import { toPercent } from './percent.ts';

/** Exempt is not 0 %: it is a kind of its own, and the documents say so. */
export const taxKinds = ['general', 'exempt'] as const;
export type TaxKind = (typeof taxKinds)[number];

/** The line of the VAT in a document. */
export const taxLabel = ({ tax_kind, tax_rate }: { tax_kind?: TaxKind; tax_rate: string }) => (tax_kind === 'exempt' ? 'Exento de IVA' : `IVA ${toPercent(tax_rate)} %`);
/** What goes after a total. */
export const withTax = (kind?: TaxKind) => (kind === 'exempt' ? ', exento de IVA' : ' con IVA');

/** While somebody chooses the kind. The answers only help: they are not saved. */
export type TaxChoice = { tax_kind?: TaxKind; is_housing?: boolean; builds_it_all?: boolean; /** Somebody chose it, or it was already saved: an answer does not change it. */ is_kind_by_hand?: boolean };

/** Nothing until the answers are enough to say it. */
export const proposedKind = ({ is_housing, builds_it_all }: TaxChoice): TaxKind | undefined =>
  is_housing && builds_it_all ? 'exempt' : is_housing === false || builds_it_all === false ? 'general' : undefined;

export function answered(choice: TaxChoice, answer: Pick<TaxChoice, 'is_housing' | 'builds_it_all'>): TaxChoice {
  const next = { ...choice, ...answer };
  const kind = proposedKind(next);
  return next.is_kind_by_hand || !kind ? next : { ...next, tax_kind: kind };
}
