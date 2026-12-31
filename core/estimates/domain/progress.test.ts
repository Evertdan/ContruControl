import { expect, test } from 'vitest';
import { amortizedRate, measure, pendingOf, problemOf, percentOf, quantityOf, type BudgetedItem } from './progress.ts';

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

test('the last estimate returns all that is left of the advance, and never more than it is worth', () => {
  const budget = (quantity: string, total: string) => [item('a', { quantity: '3', unit_price_cents: 100_01, total_price_cents: 300_03, taken: quantity === '0' ? [] : [{ quantity, total }] })];
  const amortized = (left: bigint, before: string, total: string) => measure(budget(before, total), [{ budget_item_id: 'a', quantity: '1' }], { ...terms, amortization_rate: '0.3', pending_advance: left })!.amounts.amortization_cents;
  expect(amortized(90_01n, '0', '0')).toBe(30_00);
  expect(amortized(30_01n, '2', '20002')).toBe(30_01);
  expect(amortized(40_00n, '2', '20002')).toBe(40_00);
  expect(amortized(500_00n, '2', '20002')).toBe(100_01);
  expect(amortized(0n, '2', '20002')).toBe(0);
  expect(amortized(500_00n, '1', '10001')).toBe(30_00);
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

test('the last one is the one that reaches the contract, not the one that completes a budget with more to come', () => {
  const half = (contract_left: bigint) => measure([item('a', { quantity: '2', total_price_cents: 200_00 })], [{ budget_item_id: 'a', quantity: '1' }], { ...terms, amortization_rate: '0.3', pending_advance: 50_00n, contract_left })!;
  expect(half(100_00n)).toMatchObject({ is_last: true, amounts: { amortization_cents: 50_00, tax_cents: 8_00, total_cents: 58_00 } });
  expect(half(100_01n)).toMatchObject({ is_last: false, amounts: { amortization_cents: 30_00 } });
  const first = measure([item('a', { quantity: '1', total_price_cents: 20_000_00, unit_price_cents: 20_000_00 })], [{ budget_item_id: 'a', quantity: '1' }], { ...terms, amortization_rate: '0.3', pending_advance: 30_000_00n, contract_left: 100_000_00n })!;
  expect(first).toMatchObject({ is_last: false, is_complete: true, amounts: { amortization_cents: 6_000_00 } });
});

test('the rate is only said when it explains the amount', () => {
  const rate = (amortization_cents: number) => amortizedRate({ subtotal_cents: 100_00, amortization_cents, amortization_rate: '0.3' });
  expect([rate(30_00), rate(30_01), rate(20_00), rate(50_00)]).toEqual(['0.3', '0.3', '0.3', undefined]);
});
