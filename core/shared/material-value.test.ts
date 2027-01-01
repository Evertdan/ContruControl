import { expect, test } from 'vitest';
import { dec } from './money';
import { backOfGone, chargedTo, givenBack, takenBack, valueOf, writtenCost } from './material-value';

const last = { subtotal: '20000', total: '23200' };
type Charged = [quantity: string, subtotal: number, total: number];
const saved = (all: Charged[], missing = '0') => all.map((one, index) => ({ id: String(index), quantity: one[0], subtotal: String(one[1]), total: String(one[2]), missing: one[0].startsWith('-') ? missing : '0' }));
const leaves = (charges: Charged | Charged[], quantity: string, kind?: 'general') => givenBack(saved((Array.isArray(charges[0]) ? charges : [charges]) as Charged[]), quantity, last, kind);
const back = (...args: Parameters<typeof leaves>) => {
  const { subtotal, total } = leaves(...args);
  return [Number(subtotal), Number(total)];
};

test('a cost written by hand has the VAT inside or not, and what is typed is never rounded', () => {
  expect(writtenCost(100_00, true, '0.16')).toEqual({ subtotal: '8620.689655', total: '10000' });
  expect(writtenCost(5_55, false, '0.16')).toEqual({ subtotal: '555', total: '643.8' });
  expect(writtenCost(185_00, true, '0')).toEqual({ subtotal: '18500', total: '18500' });
});

test('only an exempt project pays the VAT, and cheap units add up like their purchase', () => {
  const value = valueOf({ subtotal: '155', total: '179.8' }, '1000');
  expect([chargedTo('general', value), chargedTo('exempt', value)]).toEqual([1_550_00n, 1_798_00n]);
});

test('what leaves takes its part of what the project still has charged, and the last one takes the rest', () => {
  expect(back(['3', 100_00, 116_00], '1')).toEqual([33_33, 38_67]);
  expect(back(['2', 66_67, 77_33], '1')).toEqual([33_34, 38_67]);
  expect(back(['1', 33_33, 38_66], '1')).toEqual([33_33, 38_66]);
  expect(back(['2.5', 500_00, 580_00], '0.5')).toEqual([100_00, 116_00]);
});

test('what leaves is the last that came: the older was used first', () => {
  const first: Charged = ['10', 1_850_00, 2_146_00];
  const second: Charged = ['10', 1_000_00, 1_160_00];
  expect(back([first, second], '10')).toEqual([1_000_00, 1_160_00]);
  expect(back([first, second], '15')).toEqual([1_925_00, 2_233_00]);
  expect(back([first, ['-5', -925_00, -1_073_00], second], '15')).toEqual([1_925_00, 2_233_00]);
  expect(back([first, second, ['-10', -1_000_00, -1_160_00]], '4')).toEqual([740_00, 858_40]);
  // It never gives back more than what is still charged, even if an older return took too much.
  expect(back([first, ['-1', -1_800_00, -2_100_00]], '5')).toEqual([46_00, 46_00]);
});

test('what was not charged goes at the last cost to who receives it, and gives nothing back', () => {
  expect(back(['10', 1_850_00, 2_146_00], '12')).toEqual([2_250_00, 2_610_00]);
  expect(leaves(['10', 1_850_00, 2_146_00], '12').back).toBe(2_146_00n);
  expect(back(['0', 0, 0], '1')).toEqual([200_00, 232_00]);
  expect(leaves(['0', 0, 0], '1').back).toBe(0n);
  // A project that charges VAT gets back the last cost, up to what it still has charged.
  expect([leaves(['10', 2_100_00, 2_100_00], '5', 'general').back, leaves(['10', 2_100_00, 2_100_00], '12', 'general').back, leaves(['10', 1_850_00, 1_850_00], '10', 'general').back]).toEqual([1_000_00n, 2_000_00n, 1_850_00n]);
});

test('what is charged after it left goes back, but not what an older movement already gave back', () => {
  const gone = (charges: Charged[], missing?: string) => Number(backOfGone(saved(charges, missing), new Map([[String(charges.length > 3 ? 3 : 0), { units: dec('3'), cents: 100n }]])));
  // 4 were charged and 3 are confirmed now, for $1.
  expect(gone([['7', 500, 500], ['-5', -400, -400], ['-2', 0, 0]])).toBe(100);
  expect(gone([['7', 500, 500], ['-5', -400, -400]])).toBe(33);
  expect(gone([['7', 500, 500], ['-7', -500, -500]])).toBe(0);
  expect(gone([['7', 500, 500], ['-3', -300, -300]])).toBe(0);
  // It left before it came. Without a missing movement, what left was something else.
  const late: Charged[] = [['4', 400, 400], ['-5', -400, -400], ['-2', 0, 0], ['3', 100, 100]];
  expect([gone(late, '2'), gone(late)]).toEqual([100, 0]);
});

test('a voided delivery takes back what it charged, or what the project still has, to the cent and never below zero', () => {
  const charges = (...totals: number[]) => totals.map((total) => ({ quantity: '1', subtotal: '0', total: String(total) }));
  expect(takenBack(charges(500, 100, 200), [100n, 200n])).toEqual([100n, 200n]);
  expect(takenBack(charges(100, 300, -300), [100n, 100n, 100n])).toEqual([33n, 34n, 33n]);
  expect(takenBack(charges(300, -400), [100n, 200n])).toEqual([0n, 0n]);
  expect(takenBack(charges(300, -300), [0n])).toEqual([0n]);
});
