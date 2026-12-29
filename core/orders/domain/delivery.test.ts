import { expect, test } from 'vitest';
import { readDelivery, readLine } from './delivery';

const [cement, gravel] = [{ id: 'a', unit: 'bultos', pending_quantity: '50' }, { id: 'b', unit: 'm³', pending_quantity: '5' }];
const arrived = (ok: string, damaged = '', reason = '') => ({ ok, damaged, reason });

test('what came damaged is still missing', () => {
  expect(readLine(gravel, arrived('4', '1'))).toEqual({ ok: '4', damaged: '1', isOver: false, missing: '1' });
  expect(readLine(gravel, arrived('4,5'))).toMatchObject({ ok: '4.5', missing: '0.5' });
  expect(readLine(gravel, arrived('5', '1'))).toMatchObject({ isOver: true, missing: '0' });
  expect(readLine(gravel, arrived('x'))).toEqual({});
});

test('only what arrived is saved, with its reason', () => {
  expect(readDelivery([cement, gravel], { a: arrived('50'), b: arrived('', '1', ' Se rompió la bolsa ') }, false)).toEqual({ wrong: {}, items: [{ order_item_id: 'a', ok_quantity: '50', damaged_quantity: '0', reason: null }, { order_item_id: 'b', ok_quantity: '0', damaged_quantity: '1', reason: 'Se rompió la bolsa' }] });
  expect(readDelivery([cement], { a: arrived('') }, false).wrong).toEqual({ items: 'Escribe cuánto llegó de al menos un material.' });
  expect(readDelivery([cement], { a: arrived('-1') }, false).wrong).toEqual({ a: 'Escribe una cantidad, o déjala vacía si no llegó.' });
});

test('more than what was missing is only saved once the person says so', () => {
  expect(readDelivery([cement], { a: arrived('51') }, false).wrong).toEqual({ a: 'Solo faltan 50 bultos.' });
  expect(readDelivery([{ ...cement, pending_quantity: '0' }], { a: arrived('1') }, false).wrong).toEqual({ a: 'Este material ya se recibió completo.' });
  expect(readDelivery([cement], { a: arrived('51') }, true)).toMatchObject({ wrong: {}, items: [{ ok_quantity: '51' }] });
});
