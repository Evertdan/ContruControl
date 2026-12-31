import { expect, test } from 'vitest';
import { chargedTo, valueOf, writtenCost } from './material-value';

test('a cost written by hand has the VAT inside or not, and what is typed is never rounded', () => {
  expect(writtenCost(100_00, true, '0.16')).toEqual({ subtotal: '8620.689655', total: '10000' });
  expect(writtenCost(5_55, false, '0.16')).toEqual({ subtotal: '555', total: '643.8' });
  expect(writtenCost(185_00, true, '0')).toEqual({ subtotal: '18500', total: '18500' });
});

test('only an exempt project pays the VAT, and cheap units add up like their purchase', () => {
  const value = valueOf({ subtotal: '155', total: '179.8' }, '1000');
  expect([chargedTo('general', value), chargedTo('exempt', value)]).toEqual([1_550_00n, 1_798_00n]);
});
