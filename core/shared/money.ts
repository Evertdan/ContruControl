// Calculation rules of docs/04-reglas-de-calculo.md. Every amount is an integer in cents.
// Screens may use them to preview a result; the server calculates again and stores its own value.
const SCALE = 1_000_000n;

/** Converts decimal text to whole millionths. */
export function dec(value: string): bigint {
  const match = /^(\d+)(?:\.(\d{1,6}))?$/.exec(value);
  if (!match) throw new Error('INVALID_DECIMAL');
  return BigInt(match[1]!) * SCALE + BigInt((match[2] ?? '').padEnd(6, '0'));
}

/** Whole millionths as decimal text, without the zeros that add nothing. */
export const decimalText = (value: bigint): string => `${value / SCALE}.${(value % SCALE).toString().padStart(6, '0')}`.replace(/\.?0+$/, '');

/** Divides rounding to the nearest integer; half goes up. Only for non-negative values. */
export function divRound(a: bigint, b: bigint): bigint {
  if (a < 0n || b <= 0n) throw new Error('INVALID_DIVISION');
  return (2n * a + b) / (2n * b);
}

export const mul = (cents: bigint, factor: string): bigint => divRound(cents * dec(factor), SCALE);
/** The same with a unit price that has fractions of a cent: only the result is rounded. */
export const mulUnit = (unitCents: string, quantity: string): bigint => divRound(dec(unitCents) * dec(quantity), SCALE * SCALE);

const sum = (values: bigint[]): bigint => values.reduce((a, b) => a + b, 0n);
const min = (a: bigint, b: bigint): bigint => (a < b ? a : b);

/** `$616,250.00`. Works on digits, so large amounts keep every cent. */
export function formatMxn(cents: bigint): string {
  const digits = (cents < 0n ? -cents : cents).toString().padStart(3, '0');
  const pesos = digits.slice(0, -2).replace(/\B(?=(\d{3})+$)/g, ',');
  return `${cents < 0n ? '-' : ''}$${pesos}.${digits.slice(-2)}`;
}

/** `$1,150.50` or `1150.5`, in cents. */
export function centsOf(text: string): number | undefined {
  const amount = text.trim().replace(/^\$|MXN$/gi, '').trim();
  if (!/^([1-9]\d{0,2}(,\d{3})+|\d{1,12})(\.\d+)?$/.test(amount)) return undefined;
  const [whole, decimals = ''] = amount.replaceAll(',', '').split('.');
  return Number(mul(100n, `${whole}.${decimals.slice(0, 6) || '0'}`));
}

// ---------- Quote
export type TemplateRule = { fixed_quantity: string; per_m2: string; per_level: string };

/** Quantity of a template's concept for a surface and levels, with the 4 decimals that a quote keeps. */
export function templateQuantity(rule: TemplateRule, surface: string, levels: number): string {
  const millionths = dec(rule.fixed_quantity) + divRound(dec(rule.per_m2) * dec(surface), SCALE) + dec(rule.per_level) * BigInt(levels);
  const units = divRound(millionths, 100n);
  return `${units / 10_000n}.${(units % 10_000n).toString().padStart(4, '0')}`.replace(/\.?0+$/, '');
}

/** What the VAT of the materials adds to each peso of cost when the work is exempt: 60 % of materials at 16 % is "0.096". */
export const materialBurden = (share: string, taxRate: string): string => decimalText(mul(dec(share), taxRate));

export function quote(
  items: { quantity: string; unitCost: bigint }[],
  markup: string,
  taxRate: string,
  targetSubtotal?: bigint,
  burden = '0',
) {
  const lines = items.map((item) => {
    const unitPrice = divRound(item.unitCost * (SCALE + dec(burden)) * (SCALE + dec(markup)), SCALE * SCALE);
    return { unitPrice, cost: mul(item.unitCost, item.quantity), total: mul(unitPrice, item.quantity) };
  });
  const itemsCost = sum(lines.map((line) => line.cost));
  const materialTax = mul(itemsCost, burden);
  const cost = itemsCost + materialTax;
  const itemsTotal = sum(lines.map((line) => line.total));
  const subtotal = targetSubtotal ?? itemsTotal;
  const tax = mul(subtotal, taxRate);
  return { lines, materialTax, cost, itemsTotal, rounding: subtotal - itemsTotal, subtotal, profit: subtotal - cost, tax, total: subtotal + tax };
}

/** Markup over cost that matches a price, truncated to 6 decimals and without the zeros that add nothing, as it is saved. */
export function markupFromPrice(price: bigint, cost: bigint): string {
  if (cost <= 0n || price < cost) throw new Error('PRICE_BELOW_COST');
  return decimalText(((price - cost) * SCALE) / cost);
}

/** Margin over the sale in basis points: 2000 = 20.00 %. */
export const marginBp = (price: bigint, cost: bigint): bigint => {
  const profit = price - cost;
  return profit < 0n ? -divRound(-profit * 10_000n, price) : divRound(profit * 10_000n, price);
};

// ---------- Simulator
/** Lowest price that reaches the margin; rounds up. */
export function priceForMargin(cost: bigint, margin: string): bigint {
  const rest = SCALE - dec(margin);
  if (rest <= 0n) throw new Error('INVALID_MARGIN');
  return (cost * SCALE + rest - 1n) / rest;
}

/** Highest cost that keeps the margin; rounds down. */
export const maxCostForMargin = (price: bigint, margin: string): bigint => (price * (SCALE - dec(margin))) / SCALE;

// ---------- VAT and payments
/** Splits a total that already includes VAT. */
export function splitTaxIncluded(total: bigint, taxRate: string) {
  const subtotal = divRound(total * SCALE, SCALE + dec(taxRate));
  return { subtotal, tax: total - subtotal };
}

export function advance(contract: bigint, rate: string, taxRate: string) {
  const subtotal = mul(contract, rate);
  const tax = mul(subtotal, taxRate);
  return { subtotal, tax, total: subtotal + tax };
}

/** Part of a payment without VAT. `active` holds the valid payments of the same account. */
export function splitPayment(amount: bigint, account: { subtotal: bigint; total: bigint }, active: { amount: bigint; subtotal: bigint }[]) {
  const paid = amount + sum(active.map((payment) => payment.amount));
  if (amount <= 0n || paid > account.total) throw new Error('PAYMENT_EXCEEDS_BALANCE');
  const pending = divRound(paid * account.subtotal, account.total) - sum(active.map((payment) => payment.subtotal));
  const subtotal = pending < 0n ? 0n : min(pending, amount);
  return { subtotal, tax: amount - subtotal };
}

/** Amount of partial progress. The one that completes the quantity takes the rest of the line. */
export function partialLine(quantity: string, unitPrice: bigint, line: { quantity: string; total: bigint }, previous: { quantity: string; total: bigint }[]): bigint {
  const accumulated = dec(quantity) + sum(previous.map((part) => dec(part.quantity)));
  if (accumulated > dec(line.quantity)) throw new Error('QUANTITY_EXCEEDED');
  const before = sum(previous.map((part) => part.total));
  if (accumulated === dec(line.quantity)) return line.total - before;
  return min(mul(unitPrice, quantity), line.total - before);
}

// ---------- Estimate
export function estimate(subtotal: bigint, rate: string, pendingAdvance: bigint, taxRate: string) {
  const amortization = min(mul(subtotal, rate), pendingAdvance);
  const base = subtotal - amortization;
  const tax = mul(base, taxRate);
  return { amortization, base, tax, total: base + tax };
}

// ---------- Payroll
export type AttendanceDay = { fraction: '0' | '0.5' | '1'; wage: bigint; overtimeHours: string; overtimeRate: bigint };

export const attendancePay = (day: AttendanceDay): bigint => mul(day.wage, day.fraction) + mul(day.overtimeRate, day.overtimeHours);

export function payroll(days: AttendanceDay[], requestedDeduction: bigint, advanceBalance: bigint) {
  const gross = sum(days.map(attendancePay));
  const deduction = min(min(requestedDeduction, advanceBalance), gross);
  return { gross, deduction, net: gross - deduction };
}

// ---------- Equipment
export function hourlyCost(e: { monthlyCost: bigint; monthlyHours: string; litersPerHour: string; fuelPrice: bigint; wage: bigint; workHours: string }) {
  const perHour = (cents: bigint, hours: string) => (dec(hours) === 0n ? null : divRound(cents * SCALE, dec(hours)));
  const base = perHour(e.monthlyCost, e.monthlyHours);
  const operator = e.wage === 0n ? 0n : perHour(e.wage, e.workHours);
  const fuel = mul(e.fuelPrice, e.litersPerHour);
  return { base, operator, fuel, total: base === null || operator === null ? null : base + operator + fuel };
}

/** Charge to the project for using a machine. Operator and fuel arrive through payroll and expenses. */
export const usageCharge = (e: { ownership: 'owned' | 'rented'; base: bigint | null }, hours: string): bigint =>
  e.ownership === 'owned' && e.base !== null ? mul(e.base, hours) : 0n;

// ---------- Approval of expenses and orders
export function requiredApprover(amount: bigint, otherToday: bigint, autoLimit: bigint, managerLimit: bigint): 'none' | 'manager' | 'admin' {
  const accumulated = amount + otherToday;
  return accumulated <= autoLimit ? 'none' : accumulated <= managerLimit ? 'manager' : 'admin';
}
