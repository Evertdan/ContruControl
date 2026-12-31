import type { TaxKind } from './tax-kind.ts';

/** Over this, the law does not accept a purchase in cash: LISR, article 27, III. */
export const cashLimitCents = 2_000_00;

export type Purchase = {
  tax_kind: TaxKind; has_invoice: boolean; payment_method: string; subtotal_cents: number; total_cents: number;
  /** Its VAT is never recovered in cash. Only what comes from a machine says it. */ is_fuel?: boolean;
};

const recoversVat = ({ tax_kind, has_invoice, payment_method, total_cents, is_fuel }: Purchase) =>
  tax_kind !== 'exempt' && has_invoice && (payment_method !== 'cash' || (!is_fuel && total_cents <= cashLimitCents));

/** What a purchase costs its project: the VAT that the company does not recover is a cost too. */
export const costOf = (one: Purchase): number => (recoversVat(one) ? one.subtotal_cents : one.total_cents);
