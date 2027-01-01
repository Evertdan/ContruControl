import { costOf } from '@/core/shared/cost-vat';
import { dec, decimalText, divRound, mulUnit } from '@/core/shared/money';
import type { TaxKind } from '@/core/shared/tax-kind';

/** What some material is worth, in cents. The subtotal already has the VAT that nobody recovers; the total, also the one that only an exempt project pays. */
export type Value = { subtotal: bigint; total: bigint };
/** The same for one unit, with fractions of a cent. */
export type UnitCost = { subtotal: string; total: string };

export const valueOf = ({ subtotal, total }: UnitCost, quantity: string): Value => ({ subtotal: mulUnit(subtotal, quantity), total: mulUnit(total, quantity) });

/** The material was bought with what the law asks for: what its purchase did not recover is already in the subtotal. */
export const chargedTo = (tax_kind: TaxKind, { subtotal, total }: Value): bigint =>
  BigInt(costOf({ tax_kind, has_invoice: true, payment_method: 'transfer', subtotal_cents: Number(subtotal), total_cents: Number(total) }));

/** A cost written by hand, once the person says whether it has the VAT inside. */
export function writtenCost(cents: number, isTaxIncluded: boolean, taxRate: string): UnitCost {
  const [cost, one] = [BigInt(cents), dec('1')];
  return isTaxIncluded
    ? { subtotal: decimalText(divRound(cost * one * one, one + dec(taxRate))), total: String(cost) }
    : { subtotal: String(cost), total: decimalText(cost * (one + dec(taxRate))) };
}
