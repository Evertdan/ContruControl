import { expect, test } from 'vitest';
import { amountOf, amountsOf, checkOrder, type FormDraft, orderOf } from './order-draft';

const line = (id: string, quantity: string, price: string, budget_category_id = 'c1') => ({ id, product_id: `de-${id}`, name: id, unit: 'pza', quantity, price, budget_category_id });
const order = (lines: FormDraft['lines']): FormDraft => ({ supplier_id: 's1', location_id: 'l1', required_date: '', notes: ' ', lines });

test('the amounts are the ones of the mockup, and an unfinished line counts nothing', () => {
  expect(amountsOf([line('a', '50', '185.00'), line('b', '5', '$450'), line('c', '', '10')], '0.16')).toEqual({ each: [9_250_00n, 2_250_00n, 0n], subtotal: 11_500_00n, tax: 1_840_00n, total: 13_340_00n });
  expect(amountsOf([line('a', '12,5', '10')], '0.16').subtotal).toBe(125_00n);
  expect(amountsOf([line('a', '1,250', '10')], '0.16').subtotal).toBe(12_500_00n);
});

test('a comma is only read when it can be one thing', () => {
  expect(['2,5', '0,125', '1,250', '12,500.75', '2.50', '0'].map(amountOf)).toEqual(['2.5', '0.125', '1250', '12500.75', '2.5', '0']);
  for (const wrong of ['1,2,3', '12,5000', '1.250,50', ',5', '1250,500', '']) expect(amountOf(wrong), wrong).toBeUndefined();
});

test('it says what is missing of each material', () => {
  expect(checkOrder({ ...order([line('a', '0', 'x', '')]), supplier_id: '', location_id: '' }, { isForProject: true, isDraft: true }))
    .toEqual({ supplier_id: 'Elige un proveedor.', location_id: 'Elige dónde se entrega.', 'quantity.a': 'Escribe una cantidad mayor que cero.', 'price.a': 'Escribe el precio.', 'category.a': 'Elige una partida.' });
  expect(checkOrder(order([line('a', '1.5', '0', '')]), { isForProject: false, isDraft: false })).toEqual({});
});

test('only a draft may still have no materials', () => {
  expect(checkOrder(order([]), { isForProject: false, isDraft: true })).toEqual({});
  expect(checkOrder(order([]), { isForProject: false, isDraft: false })).toEqual({ lines: 'Agrega al menos un material.' });
});

test('what is saved has no empty texts', () => {
  expect(orderOf('o1', order([line('a', ' 12,5 ', '1,200.50', '')]))).toEqual({ id: 'o1', supplier_id: 's1', location_id: 'l1', required_date: null, notes: null, items: [{ id: 'a', product_id: 'de-a', budget_category_id: null, quantity: '12.5', unit_price_cents: 1_200_50 }] });
});
