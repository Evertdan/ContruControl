import { expect, test } from 'vitest';
import * as m from './money';

// Mandatory cases of docs/04-reglas-de-calculo.md. Amounts in cents.
const vat = '0.16';

test('quote: 25 % markup and 16 % VAT', () => {
  const q = m.quote([{ quantity: '1', unitCost: 42_500_000n }], '0.25', vat);
  expect(q).toMatchObject({ cost: 42_500_000n, profit: 10_625_000n, subtotal: 53_125_000n, tax: 8_500_000n, total: 61_625_000n, rounding: 0n });
  expect(m.marginBp(q.subtotal, q.cost)).toBe(2000n);
});
test('exempt quote: the VAT of the materials is a cost, and the client pays none', () => {
  const burden = m.materialBurden('0.6', vat);
  const q = m.quote([{ quantity: '1', unitCost: 42_500_000n }], '0.25', '0', undefined, burden);
  expect(q).toMatchObject({ materialTax: 4_080_000n, cost: 46_580_000n, profit: 11_645_000n, subtotal: 58_225_000n, tax: 0n, total: 58_225_000n, rounding: 0n });
  expect(m.marginBp(q.subtotal, q.cost)).toBe(2000n);
  // It is part of each price: the lines that the client reads add up without an adjustment.
  const lines = m.quote([{ quantity: '3', unitCost: 100n }, { quantity: '1', unitCost: 200n }], '0.25', '0', undefined, burden).lines;
  expect(lines.map((one) => one.unitPrice)).toEqual([137n, 274n]);
});
test('simulator: margin, suggested price and maximum cost', () => {
  expect(m.marginBp(500_000n, 424_000n)).toBe(1520n);
  expect(m.priceForMargin(424_000n, '0.25')).toBe(565_334n);
  expect(m.maxCostForMargin(500_000n, '0.25')).toBe(375_000n);
  expect(() => m.priceForMargin(424_000n, '1')).toThrow('INVALID_MARGIN');
});
test('estimate: amortizes the advance up to what is pending', () => {
  expect(m.estimate(3_700_000n, '0.3', 1_650_000n, vat)).toEqual({ amortization: 1_110_000n, base: 2_590_000n, tax: 414_400n, total: 3_004_400n });
  expect(m.estimate(3_700_000n, '0.3', 500_000n, vat)).toMatchObject({ amortization: 500_000n, total: 3_712_000n });
});
test('payroll: full days, half days, overtime and an advance larger than the pay', () => {
  const days = (count: number, wage: bigint, fraction: '0.5' | '1') =>
    Array.from({ length: count }, () => ({ wage, fraction, overtimeHours: '0', overtimeRate: 5_000n }));
  const jose = [...days(11, 40_000n, '1'), ...days(1, 40_000n, '0.5'), { wage: 40_000n, fraction: '1' as const, overtimeHours: '6', overtimeRate: 5_000n }];
  expect(m.payroll(jose, 0n, 0n)).toEqual({ gross: 530_000n, deduction: 0n, net: 530_000n });
  const miguel = [...days(10, 35_000n, '1'), ...days(3, 35_000n, '0.5')];
  expect(m.payroll(miguel, 500_000n, 500_000n)).toEqual({ gross: 402_500n, deduction: 402_500n, net: 0n });
});
test('equipment: cost per hour and its charge to the project', () => {
  const machine = { monthlyCost: 4_000_000n, monthlyHours: '160', litersPerHour: '7', fuelPrice: 2_500n, wage: 50_000n, workHours: '8' };
  expect(m.hourlyCost(machine)).toEqual({ base: 25_000n, operator: 6_250n, fuel: 17_500n, total: 48_750n });
  expect(m.usageCharge({ ownership: 'owned', base: 25_000n }, '8')).toBe(200_000n);
  expect(m.usageCharge({ ownership: 'rented', base: 25_000n }, '8')).toBe(0n);
  expect(m.hourlyCost({ ...machine, monthlyHours: '0' })).toMatchObject({ base: null, total: null });
});
test('expense with and without invoice', () => {
  expect(m.splitTaxIncluded(925_000n, vat)).toEqual({ subtotal: 797_414n, tax: 127_586n });
  expect(m.splitTaxIncluded(925_000n, '0')).toEqual({ subtotal: 925_000n, tax: 0n });
});
test('advance of a contract', () =>
  expect(m.advance(53_125_000n, '0.5', vat)).toEqual({ subtotal: 26_562_500n, tax: 4_250_000n, total: 30_812_500n }));
test('partial payments add up to the subtotal and VAT of the account', () => {
  const account = { subtotal: 8_621n, total: 10_000n };
  const paid: { amount: bigint; subtotal: bigint; tax: bigint }[] = [];
  for (const amount of [3_333n, 3_333n, 3_334n]) paid.push({ amount, ...m.splitPayment(amount, account, paid) });
  expect(paid.reduce((sum, p) => sum + p.subtotal, 0n)).toBe(8_621n);
  expect(paid.reduce((sum, p) => sum + p.tax, 0n)).toBe(1_379n);
  expect(() => m.splitPayment(1n, account, paid)).toThrow('PAYMENT_EXCEEDS_BALANCE');
});
test('partial progress adds up to the line', () => {
  const line = { quantity: '1', total: 10_000n };
  const done: { quantity: string; total: bigint }[] = [];
  for (const quantity of ['0.3333', '0.3333', '0.3334']) done.push({ quantity, total: m.partialLine(quantity, 10_000n, line, done) });
  expect(done.reduce((sum, p) => sum + p.total, 0n)).toBe(10_000n);
  expect(() => m.partialLine('0.0001', 10_000n, line, done)).toThrow('QUANTITY_EXCEEDED');
});
test('from the simulator to a quote the price stays fixed', () => {
  expect(m.markupFromPrice(500_000n, 424_000n)).toBe('0.179245');
  expect([m.markupFromPrice(150n, 100n), m.markupFromPrice(100n, 100n), m.markupFromPrice(1_100n, 100n)]).toEqual(['0.5', '0', '10']);
  const q = m.quote([{ quantity: '3', unitCost: 141_333n }, { quantity: '1', unitCost: 1n }], '0.179245', vat, 500_000n);
  expect(q.subtotal).toBe(500_000n);
  expect(q.itemsTotal + q.rounding).toBe(500_000n);
});
test('a price below the cost can be simulated but not converted', () => {
  expect(m.marginBp(424_000n, 500_000n)).toBe(-1792n);
  expect(() => m.markupFromPrice(424_000n, 500_000n)).toThrow('PRICE_BELOW_COST');
});
test('who approves, counting what the person already spent that day', () => {
  const approver = (amount: bigint, today = 0n) => m.requiredApprover(amount, today, 200_000n, 2_000_000n);
  expect([approver(150_000n), approver(150_000n, 150_000n), approver(200_000n), approver(2_000_001n)]).toEqual(['none', 'manager', 'none', 'admin']);
});
test('each line is rounded before adding, and half a cent goes up', () => {
  const half = { quantity: '0.5', unitCost: 1n };
  expect(m.quote([half, half], '0', '0').itemsTotal).toBe(2n);
  expect([m.divRound(1n, 2n), m.divRound(149n, 100n)]).toEqual([1n, 1n]);
  expect(() => m.divRound(-1n, 2n)).toThrow('INVALID_DIVISION');
});
test.each(['', '-1', '1.', '.5', '1e3', '1,5', '0.1234567', 'NaN'])('%j is not a valid decimal', (value) =>
  expect(() => m.dec(value)).toThrow('INVALID_DECIMAL'));
test('amounts are shown in pesos without losing cents', () => {
  expect([61_625_000n, 5n, -123_456n, 0n].map(m.formatMxn)).toEqual(['$616,250.00', '$0.05', '-$1,234.56', '$0.00']);
  expect(m.formatMxn(900_719_925_474_099_312n)).toBe('$9,007,199,254,740,993.12');
});
test('template: fixed part, surface and levels', () => {
  const rule = { fixed_quantity: '2', per_m2: '0.35', per_level: '1.5' };
  expect(m.templateQuantity(rule, '120', 2)).toBe('47');
  expect(m.templateQuantity({ ...rule, per_m2: '0.333333' }, '10.5', 1)).toBe('7');
  expect(m.templateQuantity({ ...rule, per_m2: '0.12345' }, '1', 0)).toBe('2.1235');
  expect(m.templateQuantity({ fixed_quantity: '0', per_m2: '1', per_level: '0' }, '0', 3)).toBe('0');
});
test('a decimal comes back as it was written', () => {
  for (const value of ['0', '100', '0.5', '12.0001', '50']) expect(m.decimalText(m.dec(value))).toBe(value);
});
test('an amount as it is written, and nothing when its commas do not group thousands', () => {
  expect(['1,150.50', '$1,250', '12,500,000', '0.5', '0', '0125'].map(m.centsOf)).toEqual([1_150_50, 1_250_00, 12_500_000_00, 50, 0, 125_00]);
  expect(['0,125', '012,500', '0,000', '12,50', '2,5', '1,2,3', ''].map(m.centsOf)).toEqual(Array(7).fill(undefined));
});
