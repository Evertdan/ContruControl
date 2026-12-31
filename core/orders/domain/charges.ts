import { dec, decimalText, mul, partialLine } from '@/core/shared/money';

type Charged = { quantity: string; total: bigint };
type Line = { quantity: string; unit_price_cents: number; total_cents: number };

/** What is owed for something more of a line: the ordered part completes its total, and what goes over it is owed at the price. */
export function chargeOf(line: Line, { quantity, total }: Charged = { quantity: '0', total: 0n }, more: bigint): bigint {
  const left = dec(line.quantity) - dec(quantity);
  const inside = left <= 0n ? 0n : more < left ? more : left;
  const price = BigInt(line.unit_price_cents);
  const due = inside === 0n ? 0n : partialLine(decimalText(inside), price, { quantity: line.quantity, total: BigInt(line.total_cents) }, [{ quantity, total }]);
  return (due > 0n ? due : 0n) + mul(price, decimalText(more - inside));
}

/** The VAT of all that is owed, less the one that was already registered. */
export function taxOf(owed: { subtotal: bigint; tax: bigint }, subtotal: bigint, rate: string): bigint {
  const tax = subtotal === 0n ? 0n : mul(owed.subtotal + subtotal, rate) - owed.tax;
  return tax > 0n ? tax : 0n;
}
