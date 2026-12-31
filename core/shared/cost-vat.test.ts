import { expect, test } from 'vitest';
import { costOf, type Purchase } from './cost-vat.ts';

/** An invoice of 16 %, paid by transfer in a project that charges VAT. */
const bought = (total_cents: number, change: Partial<Purchase> = {}): Purchase => ({ tax_kind: 'general', has_invoice: true, payment_method: 'transfer', total_cents, subtotal_cents: Math.round(total_cents / 1.16), ...change });

test.each<[string, Purchase, number]>([
  ['invoice and transfer', bought(1_160_00), 1_000_00],
  ['exempt project', bought(1_160_00, { tax_kind: 'exempt' }), 1_160_00],
  ['no invoice', bought(1_160_00, { has_invoice: false }), 1_160_00],
  ['cash over the limit', bought(3_480_00, { payment_method: 'cash' }), 3_480_00],
  ['fuel in cash', bought(580_00, { payment_method: 'cash', is_fuel: true }), 580_00],
])('the project is charged what the table says: %s', (_, one, cost) => {
  expect(costOf(one)).toBe(cost);
});

test('exactly the limit in cash still recovers its VAT, and one cent more does not', () => {
  expect(costOf(bought(2_000_00, { payment_method: 'cash' }))).toBe(1_724_14);
  expect(costOf(bought(2_000_01, { payment_method: 'cash' }))).toBe(2_000_01);
});

test('a check or a card has no limit, also for fuel', () => {
  for (const payment_method of ['transfer', 'check', 'debit_card', 'credit_card']) expect(costOf(bought(11_600_00, { payment_method, is_fuel: true }))).toBe(10_000_00);
});
