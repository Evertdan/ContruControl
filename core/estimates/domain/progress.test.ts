import { expect, test } from 'vitest';
import { measure, pendingOf, problemOf, percentOf, quantityOf, type BudgetedItem } from './progress.ts';

const terms = { rounding_cents: 0, amortization_rate: '0', tax_rate: '0.16', pending_advance: 0n };
const item = (id: string, more: Partial<BudgetedItem> = {}): BudgetedItem => ({ id, name: id, unit: 'm²', category: 'Obra', quantity: '1', unit_price_cents: 100_00, total_price_cents: 100_00, taken: [], ...more });

test('three parts of a concept add up to its exact line', () => {
  const taken: BudgetedItem['taken'] = [];
  for (const quantity of ['0.3333', '0.3333', '0.3334']) {
    const { items } = measure([item('a', { taken })], [{ budget_item_id: 'a', quantity }], terms)!;
    taken.push({ quantity, total: String(items[0]!.total_cents) });
  }
  expect(taken.map(({ total }) => total)).toEqual(['3333', '3333', '3334']);
  expect(pendingOf(item('a', { taken }))).toEqual({ estimated_quantity: '1', pending_quantity: '0', estimated_cents: 100_00, pending_cents: 0 });
});

test('estimating everything is the contract, with the rounding of the quote only at the end', () => {
  const budget = [item('a'), item('b', { quantity: '3', unit_price_cents: 33_33, total_price_cents: 99_99 })];
  const first = measure(budget, [{ budget_item_id: 'a', quantity: '1' }], { ...terms, rounding_cents: 1 })!;
  expect(first.amounts).toMatchObject({ rounding_cents: 0, subtotal_cents: 100_00 });
  const rest = [item('a', { taken: [{ quantity: '1', total: '10000' }] }), budget[1]!];
  const last = measure(rest, [{ budget_item_id: 'b', quantity: '3' }], { ...terms, rounding_cents: 1 })!;
  expect(last.amounts).toEqual({ rounding_cents: 1, subtotal_cents: 100_00, amortization_cents: 0, tax_cents: 16_00, total_cents: 116_00 });
  expect(measure([item('a')], [{ budget_item_id: 'a', quantity: '1' }], { ...terms, rounding_cents: -100_01 })).toBeUndefined();
});

test('a line cannot ask for more than what is left, nor for a concept of another budget', () => {
  const budget = [item('a', { quantity: '10', taken: [{ quantity: '7.5', total: '7500' }] })];
  expect(problemOf(budget, [{ budget_item_id: 'a', quantity: '2.5' }])).toBeUndefined();
  expect(problemOf(budget, [{ budget_item_id: 'a', quantity: '2.5001' }])).toEqual({ index: 0, pending: '2.5' });
  expect(problemOf(budget, [{ budget_item_id: 'z', quantity: '1' }])).toEqual({ index: 0 });
});

test('the last estimate returns the cents of the advance that rounding left, and nothing more', () => {
  const budget = (quantity: string, total: string) => [item('a', { quantity: '3', unit_price_cents: 100_01, total_price_cents: 300_03, taken: quantity === '0' ? [] : [{ quantity, total }] })];
  const amortized = (left: bigint, before: string, total: string) => measure(budget(before, total), [{ budget_item_id: 'a', quantity: '1' }], { ...terms, amortization_rate: '0.3', pending_advance: left })!.amounts.amortization_cents;
  expect(amortized(90_01n, '0', '0')).toBe(30_00);
  expect(amortized(30_01n, '2', '20002')).toBe(30_01);
  expect(amortized(40_00n, '2', '20002')).toBe(30_00);
});

test('a percentage becomes the quantity that is saved, and all that is left is taken exactly', () => {
  expect(percentOf('0.8', '1')).toBe('80');
  expect(percentOf('1', '3')).toBe('33.33');
  expect(quantityOf('80', { quantity: '1', pending_quantity: '1' })).toBe('0.8');
  expect(quantityOf('12,5', { quantity: '33.33', pending_quantity: '33.33' })).toBe('4.1663');
  expect(quantityOf('0,5', { quantity: '100', pending_quantity: '100' })).toBe('0.5');
  expect(quantityOf('66.67', { quantity: '3', pending_quantity: '2' })).toBe('2');
  for (const wrong of ['', '0', '-1', '66.68', '101', 'todo', '1.234', '1,2,3', '1,250', ',5']) expect(quantityOf(wrong, { quantity: '3', pending_quantity: '2' }), wrong).toBeUndefined();
});
