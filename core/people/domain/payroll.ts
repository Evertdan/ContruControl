import { attendancePay, mul } from '@/core/shared/money';
import type { OpenAdvance } from './advance';
import { dayPays, type LaborRules, minimumOf, overtimeParts, type OvertimePart, restParts, rulesOn } from './labor';
import { backedAdvances, deductLaborAdvances, type LaborAdvance, loanLimit } from './labor-advance';

/** One day of a list that nobody has paid yet, with the wage that it had. */
export type UnpaidDay = { id: string; employee_id: string; date: string; project_id: string; budget_category_id: string | null; day_fraction: '0' | '0.5' | '1'; overtime_hours: string; daily_wage_cents: number; overtime_rate_cents: number; is_holiday?: boolean };
export type Pay = {
  full_days: number; half_days: number; overtime_hours: string; gross_cents: number; deductions_cents: number; net_cents: number;
  /** What is still owed of the advances after this pay. */
  pending_advances_cents: number;
};
export type Charge = { project_id: string; budget_category_id: string | null; amount_cents: number };

/**
 * A day of the weeks of a worker. `paid_overtime_cents` is what its extra hours and its worked holiday got by law, or null if no
 * receipt says it, and `paid_day_cents` what it got as a day.
 */
export type WeekDay = UnpaidDay & { is_paid: boolean; paid_overtime_cents: number | null; paid_day_cents?: number | null };
/**
 * What the law needs to value some days: `days` holds the whole weeks that they touch, from every project, paid or not. Those of
 * one date that are already paid come in the order in which they were paid. `includes_rest` is null while nobody has answered.
 * The zone and the trade say the minimum wage, which limits what is taken of a loan.
 */
export type Weeks = { rules: LaborRules[]; includes_rest: boolean | null; days: WeekDay[]; zone: 'general' | 'border'; trade: string | null };
export type HolidayPart = { days: string; rate_cents: number; amount_cents: number };
/**
 * What a receipt pays for one day by law. Of a day that another receipt paid, only what was missing: in `day_cents`, a holiday that
 * nobody pays any more, and in `difference_cents`, its extra hours and its worked holiday. `unworked` is part of `day_cents`, and
 * `worked` is not. `paid_days` is how many days `day_cents` is worth.
 */
export type DayPay = { id: string; date: string; project_id: string; budget_category_id: string | null; paid_days: string; day_cents: number; holiday: { unworked: HolidayPart; worked: HolidayPart }; rest_cents: number; double: OvertimePart; triple: OvertimePart; difference_cents: number };

const lineOf = ({ project_id, budget_category_id }: Pick<UnpaidDay, 'project_id' | 'budget_category_id'>) => `${project_id} ${budget_category_id}`;
const none: OvertimePart = { hours: '0', rate_cents: 0, amount_cents: 0 };
/** Without `worked_cents`, what is paid is a holiday that was not worked. */
const holidayOf = (wage: number, unworked: number, unworked_cents: number, worked = '0', worked_cents = 0): DayPay['holiday'] => ({
  unworked: { days: String(unworked), rate_cents: wage, amount_cents: unworked_cents }, worked: { days: worked_cents > 0 ? worked : '0', rate_cents: 2 * wage, amount_cents: worked_cents },
});

function payByLaw(days: UnpaidDay[], { rules, includes_rest, days: weeks }: Weeks): DayPay[] {
  const mine = new Set(days.map(({ id }) => id));
  // In one date, what was paid goes first and then what is paid now, so what comes later never moves it.
  const rank = (one: WeekDay) => (one.is_paid ? 0 : mine.has(one.id) ? 1 : 2);
  const all = weeks.filter(({ date }) => rulesOn(rules, date)).sort((a, b) => a.date.localeCompare(b.date) || rank(a) - rank(b));
  const worked = all.map((one) => ({ ...one, holiday: one.is_holiday ?? false }));
  const [overtime, pays] = [overtimeParts(worked, rules), dayPays(worked)];
  // A paid day is only corrected by the lists that this payroll pays: one still unpaid can change, and its own payroll corrects it.
  const settled = worked.filter((one) => rank(one) < 2);
  const settledDays = dayPays(settled);
  const corrected = new Map(overtimeParts(settled, rules).map((one, i) => [settled[i]!.id, { day_cents: settledDays[i]!.day_cents, extra_cents: one!.double.amount_cents + one!.triple.amount_cents + settledDays[i]!.holiday_cents }]));
  const parts = all.flatMap((one, i): DayPay[] => {
    const { id, date, project_id, budget_category_id, day_fraction, daily_wage_cents: wage, paid_overtime_cents, paid_day_cents } = one;
    const line = { id, date, project_id, budget_category_id, rest_cents: 0 };
    const { double, triple } = overtime[i]!;
    if (mine.has(id)) {
      const { paid_days, day_cents, holiday_cents } = pays[i]!;
      const holiday = holidayOf(wage, paid_days - Number(day_fraction), day_cents - Number(mul(BigInt(wage), day_fraction)), day_fraction, holiday_cents);
      return [{ ...line, paid_days: String(paid_days), day_cents, holiday, double, triple, difference_cents: 0 }];
    }
    const now = corrected.get(id);
    if (!now || paid_overtime_cents === null) return [];
    const difference_cents = Math.max(0, now.extra_cents - paid_overtime_cents);
    // A list still unpaid may say that the holiday was worked: then that one pays the day.
    const day_cents = Math.max(0, Math.min(now.day_cents, pays[i]!.day_cents) - (paid_day_cents ?? now.day_cents));
    const paid_days = day_cents > 0 ? Math.round((2 * day_cents) / wage) / 2 : 0;
    return difference_cents + day_cents > 0 ? [{ ...line, paid_days: String(paid_days), day_cents, holiday: holidayOf(wage, paid_days, day_cents), double: none, triple: none, difference_cents }] : [];
  });
  if (includes_rest !== false) return parts;
  // With the days of each project and budget line together, each one gets the same as if the rest was split among them.
  const grouped = [...Map.groupBy(parts, lineOf).values()].flat();
  const rests = restParts(grouped.map(({ day_cents }) => day_cents));
  return grouped.map((one, i) => ({ ...one, rest_cents: rests[i]! }));
}

/** The most that this pay takes of the loans. A day before the first rules has no known minimum, so nothing is taken from it. */
function loanLimitOf(days: UnpaidDay[], by_law: DayPay[], { rules, includes_rest, zone, trade }: Weeks): number {
  const lawful = days.filter(({ date }) => rulesOn(rules, date));
  return loanLimit({
    pay_cents: by_law.reduce((all, one) => all + one.day_cents + one.rest_cents, 0), days: String(by_law.reduce((all, one) => all + Number(one.paid_days), 0)),
    // With days of two years, the higher minimum.
    minimum_cents: Math.max(0, ...lawful.map(({ date }) => minimumOf(rulesOn(rules, date)!, zone, trade))), rest_included: includes_rest ?? false,
  });
}

const payBefore = (day: UnpaidDay) => Number(attendancePay({ fraction: day.day_fraction, wage: BigInt(day.daily_wage_cents), overtimeHours: day.overtime_hours, overtimeRate: BigInt(day.overtime_rate_cents) }));

/** What these days are worth until a date, with the rest of only those days: to the cent, the same as if nothing was worked later. */
export function earnedUntil(days: UnpaidDay[], by_law: DayPay[], { rules, includes_rest }: Weeks, until: string): number {
  const lawful = by_law.filter(({ date }) => date <= until);
  const worked = lawful.reduce((all, one) => all + one.day_cents, 0);
  const extra = lawful.reduce((all, one) => all + one.holiday.worked.amount_cents + one.double.amount_cents + one.triple.amount_cents + one.difference_cents, 0);
  const before = days.filter(({ date }) => date <= until && !rulesOn(rules, date)).reduce((all, one) => all + payBefore(one), 0);
  return before + worked + extra + (includes_rest === false ? restParts([worked])[0]! : 0);
}

/**
 * What a worker is paid for these days. Each day goes to the project and budget line where it was worked, so the charges add up to
 * the gross. A day before the first rules is paid at the captured rate, without rest; `by_law` has all the others. `owed` is how these days back each advance.
 */
export function payOf(days: UnpaidDay[], advances: OpenAdvance[], asked?: number, weeks: Weeks = { rules: [], includes_rest: true, days: [], zone: 'general', trade: null }): { pay: Pay; charges: Charge[]; deductions: { id: string; amount_cents: number }[]; by_law: DayPay[]; owed: LaborAdvance[] } {
  const charges = new Map<string, Charge>();
  let gross = 0;
  const charge = (day: Pick<UnpaidDay, 'project_id' | 'budget_category_id'>, amount: number) => {
    const { project_id, budget_category_id } = day;
    gross += amount;
    charges.set(lineOf(day), { project_id, budget_category_id, amount_cents: (charges.get(lineOf(day))?.amount_cents ?? 0) + amount });
  };
  for (const day of days.filter(({ date }) => !rulesOn(weeks.rules, date))) {
    charge(day, payBefore(day));
  }
  const by_law = payByLaw(days, weeks);
  for (const one of by_law) charge(one, one.day_cents + one.rest_cents + one.holiday.worked.amount_cents + one.double.amount_cents + one.triple.amount_cents + one.difference_cents);
  const owed = backedAdvances(advances, (date) => earnedUntil(days, by_law, weeks, date));
  const { deductions, deducted_cents, net_cents, pending_cents } = deductLaborAdvances(owed, gross, loanLimitOf(days, by_law, weeks), asked);
  const count = (fraction: string) => days.filter((one) => one.day_fraction === fraction).length;
  // Hours have at most two decimals, so they are added as hundredths.
  const overtime = days.reduce((all, one) => all + Math.round(Number(one.overtime_hours) * 100), 0) / 100;
  return {
    pay: { full_days: count('1'), half_days: count('0.5'), overtime_hours: String(overtime), gross_cents: gross, deductions_cents: deducted_cents, net_cents, pending_advances_cents: pending_cents },
    charges: [...charges.values()].filter(({ amount_cents }) => amount_cents > 0), deductions: deductions.map((one) => ({ id: one.id, amount_cents: one.on_account_cents + one.loan_cents })), by_law, owed,
  };
}

/** Whether somebody has to say first if the wage of these days already includes the rest. */
export const needsRestAnswer = (days: UnpaidDay[], { rules, includes_rest }: Weeks): boolean => includes_rest === null && days.some(({ date }) => rulesOn(rules, date));

/** The same pay when it was agreed to take less of the advances. */
export function withDeduction(pay: Pay, asked: number): Pay {
  const deductions_cents = Math.min(pay.deductions_cents, Math.max(0, asked));
  return { ...pay, deductions_cents, net_cents: pay.gross_cents - deductions_cents, pending_advances_cents: pay.pending_advances_cents + pay.deductions_cents - deductions_cents };
}
