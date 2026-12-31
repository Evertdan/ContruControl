import { toPercent } from './percent.ts';

/** Exempt is not 0 %: it is a kind of its own, and the documents say so. */
export const taxKinds = ['general', 'exempt'] as const;
export type TaxKind = (typeof taxKinds)[number];

/** The line of the VAT in a document. */
export const taxLabel = ({ tax_kind, tax_rate }: { tax_kind?: TaxKind; tax_rate: string }) => (tax_kind === 'exempt' ? 'Exento de IVA' : `IVA ${toPercent(tax_rate)} %`);
/** What goes after a total. */
export const withTax = (kind?: TaxKind) => (kind === 'exempt' ? ', exento de IVA' : ' con IVA');
