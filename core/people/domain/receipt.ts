import { attendancePay } from '@/core/shared/money';

export type ReceiptDay = { date: string; project_name: string; day_fraction: '0' | '0.5' | '1'; overtime_hours: string; daily_wage_cents: number; overtime_rate_cents: number };
/** `12 días × $400.00`. A worker whose wage changed has one line for each wage. */
export type ReceiptLine = { kind: 'full' | 'half' | 'overtime'; quantity: string; rate_cents: number; amount_cents: number };

/** What the days are worth, line by line. Each day is rounded alone, as when it was calculated, so the lines add up to the gross. */
export function receiptLines(days: ReceiptDay[]): ReceiptLine[] {
  const lines = new Map<string, ReceiptLine & { hundredths: number }>();
  const add = (kind: ReceiptLine['kind'], hundredths: number, rate_cents: number, amount: bigint) => {
    const line = lines.get(`${kind} ${rate_cents}`) ?? { kind, quantity: '0', rate_cents, amount_cents: 0, hundredths: 0 };
    lines.set(`${kind} ${rate_cents}`, { ...line, hundredths: line.hundredths + hundredths, amount_cents: line.amount_cents + Number(amount) });
  };
  for (const { day_fraction: fraction, overtime_hours, daily_wage_cents, overtime_rate_cents } of days) {
    if (fraction !== '0') add(fraction === '1' ? 'full' : 'half', 100, daily_wage_cents, attendancePay({ fraction, wage: BigInt(daily_wage_cents), overtimeHours: '0', overtimeRate: 0n }));
    if (Number(overtime_hours) > 0) add('overtime', Math.round(Number(overtime_hours) * 100), overtime_rate_cents, attendancePay({ fraction: '0', wage: 0n, overtimeHours: overtime_hours, overtimeRate: BigInt(overtime_rate_cents) }));
  }
  const order = ['full', 'half', 'overtime'];
  return [...lines.values()].sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind)).map(({ hundredths, ...line }) => ({ ...line, quantity: String(hundredths / 100) }));
}
