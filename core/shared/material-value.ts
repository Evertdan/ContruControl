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

/** What a project was charged for some material when it came or, in negative, what it got back when it left. `missing` is how much of what left was not in the stock: its arrival is still to be saved. */
export type Charge = { id: string; quantity: string; subtotal: string; total: string; missing: string };
/** One of its costs or, in negative, what compensated it or went back. */
export type Cost = Pick<Charge, 'subtotal' | 'total'>;
type Lot = { units: bigint } & Value;
const unitsOf = (quantity: string): bigint => (quantity.startsWith('-') ? -dec(quantity.slice(1)) : dec(quantity));
const least = (...some: bigint[]) => some.reduce((a, b) => (a < b ? a : b));
const atLeastZero = (one: bigint) => (one > 0n ? one : 0n);

/** What is still charged, from each cost in the order in which it was charged and not in which the material came. Once nothing is left of the total, nothing is of the subtotal: what left was also worth what was never charged. */
function stillCharged(costs: Cost[]): Value {
  const left = { subtotal: 0n, total: 0n };
  for (const { subtotal, total } of costs) {
    left.total += BigInt(total);
    left.subtotal = left.total === 0n ? 0n : left.subtotal + BigInt(subtotal);
  }
  return { subtotal: atLeastZero(least(left.subtotal, left.total)), total: atLeastZero(left.total) };
}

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
 * Repeats what came and left, in the order it was saved. Answers what is still charged, `gone`, how much each movement took that was never charged, and `over`, what was given back for it anyway before that was refused.
 * What left before its arrival was saved is the first thing that the next arrival covers.
 */
function replay(charges: Charge[]) {
  const lots: Lot[] = [];
  let left = 0n;
  const gone = new Map<string, bigint>();
  const late: { id: string; units: bigint }[] = [];
  let over = 0n;
  for (const charge of charges) {
    const one = { units: unitsOf(charge.quantity), subtotal: BigInt(charge.subtotal), total: BigInt(charge.total) };
    left += one.total;
    if (one.units > 0n) {
      const lot = [one];
      for (const debt of late) {
        const some = least(debt.units, lot[0]?.units ?? 0n);
        const part = takeLast(lot, some);
        debt.units -= some;
        gone.set(debt.id, gone.get(debt.id)! - some);
        over = atLeastZero(over - part.total);
      }
      lots.push(...lot);
    } else if (one.units < 0n) {
      const uncharged = -one.units - lots.reduce((sum, { units }) => sum + units, 0n);
      takeLast(lots, -one.units);
      if (uncharged < 0n) continue;
      if (left < -over) over = -left;
      gone.set(charge.id, uncharged);
      late.push({ id: charge.id, units: least(uncharged, dec(charge.missing)) });
    }
  }
  return { lots, left, gone, over };
}

/**
 * What some material that now leaves a project is worth for whoever receives it and, in `back`, what the project gets back: never more than what it still has charged, and nothing for what was never charged.
 * An exempt project gets back what it was charged, and its last unit takes all that is left. Another one, the last cost.
 * What was never charged, like what came over an order and nobody confirmed, is worth the last cost for who receives it, as when it comes from a warehouse.
 */
export function givenBack(charges: Charge[], quantity: string, last: UnitCost, taxKind: TaxKind = 'exempt', costs: Cost[] = charges): Value & { back: bigint } {
  const { lots } = replay(charges);
  const balance = stillCharged(costs);
  const [asked, units] = [dec(quantity), lots.reduce((sum, lot) => sum + lot.units, 0n)];
  const some = least(asked, units);
  if (taxKind !== 'exempt') return { ...valueOf(last, quantity), back: least(valueOf(last, decimalText(some)).subtotal, balance.total) };
  const part = some === units ? (units === 0n ? { subtotal: 0n, total: 0n } : balance) : takeLast(lots, some);
  const rest = valueOf(last, decimalText(asked - some));
  const back = least(part.total, balance.total);
  return { subtotal: least(part.subtotal, balance.subtotal) + rest.subtotal, total: back + rest.total, back };
}

/** What goes back of what was just charged, because that part of the material had already left, like an excess that is confirmed late. `fresh` is what was charged now, by the movement in which it came. */
export function backOfGone(charges: Charge[], fresh: Map<string, { units: bigint; cents: bigint }>): bigint {
  const after = replay(charges);
  const before = replay(charges.map((one) => {
    const now = fresh.get(one.id);
    return now ? { ...one, quantity: decimalText(unitsOf(one.quantity) - now.units), total: String(BigInt(one.total) - now.cents) } : one;
  }));
  const sum = (some: Iterable<bigint>) => [...some].reduce((a, b) => a + b, 0n);
  const units = sum(before.gone.values()) - sum(after.gone.values());
  if (units <= 0n) return 0n;
  const now = [...fresh.values()];
  return atLeastZero(least(divRound(sum(now.map((one) => one.cents)) * units, sum(now.map((one) => one.units))) - before.over, after.left));
}

/** What a voided delivery takes back of each of its costs of one material: whole, or among all what the project is still charged for it if some was already given back. Rounding what is accumulated, the parts always add up to it. */
export function takenBack(charges: Pick<Charge, 'total'>[], costs: bigint[]): bigint[] {
  const [charged, left] = [costs, charges.map(({ total }) => BigInt(total))].map((some) => some.reduce((sum, one) => sum + one, 0n)) as [bigint, bigint];
  const taken = left < 0n ? 0n : left < charged ? left : charged;
  if (charged === 0n) return costs;
  let upTo = 0n;
  const partOf = (accumulated: bigint) => divRound(taken * accumulated, charged);
  return costs.map((cost) => partOf((upTo += cost)) - partOf(upTo - cost));
}
