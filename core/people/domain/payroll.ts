import { attendancePay } from '@/core/shared/money';
import { deductAdvances, type OpenAdvance } from './advance';

/** One day of a list that nobody has paid yet, with the wage that it had. */
export type UnpaidDay = { id: string; employee_id: string; project_id: string; budget_category_id: string | null; day_fraction: '0' | '0.5' | '1'; overtime_hours: string; daily_wage_cents: number; overtime_rate_cents: number };
export type Pay = {
  full_days: number; half_days: number; overtime_hours: string; gross_cents: number; deductions_cents: number; net_cents: number;
  /** What is still owed of the advances after this pay. */
  pending_advances_cents: number;
};
export type Charge = { project_id: string; budget_category_id: string | null; amount_cents: number };

/** What a worker is paid for these days. Each day goes to the project and budget line where it was worked, so the charges add up to the gross. */
export function payOf(days: UnpaidDay[], advances: OpenAdvance[], asked?: number): { pay: Pay; charges: Charge[]; deductions: { id: string; amount_cents: number }[] } {
  const charges = new Map<string, Charge>();
  let gross = 0;
  for (const { project_id, budget_category_id, day_fraction, daily_wage_cents, overtime_hours, overtime_rate_cents } of days) {
    const amount = Number(attendancePay({ fraction: day_fraction, wage: BigInt(daily_wage_cents), overtimeHours: overtime_hours, overtimeRate: BigInt(overtime_rate_cents) }));
    gross += amount;
    const key = `${project_id} ${budget_category_id}`;
    charges.set(key, { project_id, budget_category_id, amount_cents: (charges.get(key)?.amount_cents ?? 0) + amount });
  }
  const { deductions, deducted_cents, net_cents, pending_cents } = deductAdvances(advances, gross, asked);
  const count = (fraction: string) => days.filter((one) => one.day_fraction === fraction).length;
  // Hours have at most two decimals, so they are added as hundredths.
  const overtime = days.reduce((all, one) => all + Math.round(Number(one.overtime_hours) * 100), 0) / 100;
  return {
    pay: { full_days: count('1'), half_days: count('0.5'), overtime_hours: String(overtime), gross_cents: gross, deductions_cents: deducted_cents, net_cents, pending_advances_cents: pending_cents },
    charges: [...charges.values()].filter(({ amount_cents }) => amount_cents > 0), deductions,
  };
}

/** The same pay when it was agreed to take less of the advances. */
export function withDeduction(pay: Pay, asked: number): Pay {
  const deductions_cents = Math.min(pay.deductions_cents, Math.max(0, asked));
  return { ...pay, deductions_cents, net_cents: pay.gross_cents - deductions_cents, pending_advances_cents: pay.pending_advances_cents + pay.deductions_cents - deductions_cents };
}
