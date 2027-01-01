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

/** What a project was charged for some material when it came or, in negative, what it got back when it left. */
export type Charge = { quantity: string; subtotal: string; total: string };
type Lot = { units: bigint } & Value;
const unitsOf = (quantity: string): bigint => (quantity.startsWith('-') ? -dec(quantity.slice(1)) : dec(quantity));

/** The older material is used first, so what leaves is the last that came and is still there. */
function takeLast(lots: Lot[], units: bigint): Value {
  const taken = { subtotal: 0n, total: 0n };
  for (let lot = lots.at(-1); units > 0n && lot; lot = lots.at(-1)) {
    const some = units < lot.units ? units : lot.units;
    const part = { subtotal: divRound(lot.subtotal * some, lot.units), total: divRound(lot.total * some, lot.units) };
    for (const key of ['subtotal', 'total'] as const) { taken[key] += part[key]; lot[key] -= part[key]; }
    lot.units -= some;
    units -= some;
    if (lot.units === 0n) lots.pop();
  }
  return taken;
}

/**
 * What a project gets back for the material that now leaves it, never more than what it still has charged. The last unit takes all that is left, so nothing stays in the project.
 * What was never charged, like something that was found in a count, goes at the last cost. The charges come in the order they were saved.
 */
export function givenBack(charges: Charge[], quantity: string, last: UnitCost): Value {
  const lots: Lot[] = [];
  const left: Lot = { units: 0n, subtotal: 0n, total: 0n };
  for (const charge of charges) {
    const one = { units: unitsOf(charge.quantity), subtotal: BigInt(charge.subtotal), total: BigInt(charge.total) };
    for (const key of ['units', 'subtotal', 'total'] as const) left[key] += one[key];
    if (one.units > 0n) lots.push(one);
    else takeLast(lots, -one.units);
  }
  const least = (...some: bigint[]) => some.reduce((a, b) => (a < b ? a : b));
  const atLeastZero = (one: bigint) => (one > 0n ? one : 0n);
  const [asked, units, total] = [dec(quantity), atLeastZero(left.units), atLeastZero(left.total)];
  const balance = { subtotal: atLeastZero(least(left.subtotal, total)), total };
  const some = least(asked, units);
  const part = some === units ? (units === 0n ? { subtotal: 0n, total: 0n } : balance) : takeLast(lots, some);
  const rest = valueOf(last, decimalText(asked - some));
  return { subtotal: least(part.subtotal, balance.subtotal) + rest.subtotal, total: least(part.total, balance.total) + rest.total };
}

/** What a voided delivery takes back of each of its costs of one material: whole, or among all what the project is still charged for it if some was already given back. Rounding what is accumulated, the parts always add up to it. */
export function takenBack(charges: Charge[], costs: bigint[]): bigint[] {
  const [charged, left] = [costs, charges.map(({ total }) => BigInt(total))].map((some) => some.reduce((sum, one) => sum + one, 0n)) as [bigint, bigint];
  const taken = left < 0n ? 0n : left < charged ? left : charged;
  let upTo = 0n;
  const partOf = (accumulated: bigint) => divRound(taken * accumulated, charged);
  return costs.map((cost) => partOf((upTo += cost)) - partOf(upTo - cost));
}
