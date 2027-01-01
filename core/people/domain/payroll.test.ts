import { expect, test } from 'vitest';
import type { OpenAdvance } from './advance';
import type { LaborRules } from './labor';
import { needsRestAnswer, payOf, type UnpaidDay, type WeekDay, type Weeks, withDeduction } from './payroll';

const days = (count: number, change: Partial<UnpaidDay> = {}): UnpaidDay[] =>
  Array.from({ length: count }, (_, i) => ({ id: `${i}`, employee_id: 'jose', date: '2026-01-13', project_id: 'casa', budget_category_id: null, day_fraction: '1', overtime_hours: '0', daily_wage_cents: 40_000, overtime_rate_cents: 5_000, ...change }));

test('José and Miguel are paid as in guide 04', () => {
  const jose = [...days(9), ...days(3, { overtime_hours: '2' }), ...days(1, { day_fraction: '0.5' }), ...days(1, { day_fraction: '0' })];
  expect(payOf(jose, []).pay).toEqual({ full_days: 12, half_days: 1, overtime_hours: '6', gross_cents: 530_000, deductions_cents: 0, net_cents: 530_000, pending_advances_cents: 0 });
  const wage = { daily_wage_cents: 35_000 };
  const miguel = [...days(10, wage), ...days(3, { ...wage, day_fraction: '0.5' })];
  expect(payOf(miguel, [{ id: 'a', pending_cents: 500_000 }]).pay).toMatchObject({ gross_cents: 402_500, deductions_cents: 402_500, net_cents: 0, pending_advances_cents: 97_500 });
});

test('each day is charged where it was worked, with the wage that it had, and the charges add up to the gross', () => {
  const { pay, charges } = payOf([
    ...days(2), ...days(1, { budget_category_id: 'muros' }), ...days(1, { project_id: 'nave', day_fraction: '0.5', daily_wage_cents: 33_333 }), ...days(1, { project_id: 'nave', overtime_hours: '1.25', overtime_rate_cents: 3_333 }), ...days(1, { project_id: 'patio', day_fraction: '0' }),
  ], []);
  // Half of $333.33 and 1.25 h at $33.33 are rounded one by one.
  expect(charges).toEqual([{ project_id: 'casa', budget_category_id: null, amount_cents: 80_000 }, { project_id: 'casa', budget_category_id: 'muros', amount_cents: 40_000 }, { project_id: 'nave', budget_category_id: null, amount_cents: 16_667 + 40_000 + 4_166 }]);
  expect(charges.reduce((total, one) => total + one.amount_cents, 0)).toBe(pay.gross_cents);
});

test('agreeing to take less gives the same as calculating it that way', () => {
  const day: UnpaidDay = { id: 'd', employee_id: 'e', date: '2026-01-13', project_id: 'p', budget_category_id: null, day_fraction: '1', overtime_hours: '0', daily_wage_cents: 400_00, overtime_rate_cents: 0 };
  const advances = [{ id: 'one', pending_cents: 300_00 }, { id: 'two', pending_cents: 300_00 }];
  const all = payOf([day], advances).pay;
  for (const asked of [0, 150_00, 400_00, 900_00]) expect(withDeduction(all, asked)).toEqual(payOf([day], advances, asked).pay);
});

const rules: LaborRules[] = [{ starts_on: '2027-01-01', double_hours: 9, triple_hours: 4, minimum_cents: { general: 348_12, border: 462_91 }, trade_minimum_cents: { mason: 401_60 } }];
/** A day of January 2027; the 4th is a Monday. At $480 the hour is $120 at double and $180 at triple. */
const on = (day: number, more: Partial<WeekDay> = {}): WeekDay =>
  ({ id: `${day}`, employee_id: 'jose', date: `2027-01-${String(day).padStart(2, '0')}`, project_id: 'casa', budget_category_id: null, day_fraction: '1', overtime_hours: '0', daily_wage_cents: 480_00, overtime_rate_cents: 0, is_paid: false, paid_overtime_cents: null, ...more });
const lawful = (mine: WeekDay[], others: WeekDay[] = [], includes_rest: boolean | null = true) => payOf(mine, [], undefined, { rules, includes_rest, days: [...others, ...mine], zone: 'general', trade: null });
const amounts = ({ charges }: ReturnType<typeof payOf>) => Object.fromEntries(charges.map((one) => [one.project_id, one.amount_cents]));

test('by law José gets $6,720, with the rest inside his $480', () => {
  const work = [5, 6, 7, 8, 9, 11, 12, 13, 14, 15, 16, 18].map((day) => on(day, day < 8 ? { overtime_hours: '2' } : {}));
  expect(lawful([...work, on(19, { day_fraction: '0.5' })]).pay).toMatchObject({ full_days: 12, half_days: 1, overtime_hours: '6', gross_cents: 6_720_00, net_cents: 6_720_00 });
});

test('the hours of the week in another project use up the double, and only the asked days are paid', () => {
  const nave = on(4, { id: 'nave', project_id: 'nave', overtime_hours: '8' });
  const { pay, charges, by_law } = lawful([on(5, { overtime_hours: '3' })], [nave]);
  // One hour at double and two at triple.
  expect([pay.gross_cents, charges]).toEqual([480_00 + 120_00 + 360_00, [{ project_id: 'casa', budget_category_id: null, amount_cents: 960_00 }]]);
  expect(by_law.map(({ id }) => id)).toEqual(['5']);
});

test('the rest that is not included is split among the projects and lines, to the cent', () => {
  const wage = { daily_wage_cents: 400_01 };
  const result = lawful([on(4, wage), on(5, { ...wage, project_id: 'nave' }), on(6, { ...wage, budget_category_id: 'muros' }), on(7, wage)], [], false);
  // $1,600.04 / 6 = $266.67. Extra hours do not count.
  expect(result.pay.gross_cents).toBe(1_600_04 + 266_67);
  expect(result.charges.map((one) => one.amount_cents - 400_01 * (one.project_id === 'casa' && !one.budget_category_id ? 2 : 1))).toEqual([133_34, 66_67, 66_66]);
  expect(lawful([on(4, { overtime_hours: '2' })], [], false).pay.gross_cents).toBe(480_00 + 80_00 + 240_00);
});

test('a late list that sends paid hours to the triple leaves a difference where they were worked', () => {
  const paid = on(6, { id: 'paid', project_id: 'nave', budget_category_id: 'muros', is_paid: true, overtime_hours: '9', paid_overtime_cents: 9 * 120_00 });
  const late = on(5, { overtime_hours: '2' });
  const { charges, by_law } = lawful([late], [paid]);
  expect(charges).toEqual([{ project_id: 'casa', budget_category_id: null, amount_cents: 480_00 + 240_00 }, { project_id: 'nave', budget_category_id: 'muros', amount_cents: 2 * 60_00 }]);
  expect(by_law[1]).toMatchObject({ id: 'paid', day_cents: 0, difference_cents: 120_00 });
  // Paid once, never negative, and never for what nobody wrote down.
  for (const paid_overtime_cents of [1_200_00, 9_999_00, null]) expect(amounts(lawful([late], [{ ...paid, paid_overtime_cents }]))).toEqual({ casa: 720_00 });
});

test('a late list of another project corrects what was paid only in the payroll that pays that list', () => {
  const paid = on(5, { id: 'paid', overtime_hours: '9', is_paid: true, paid_overtime_cents: 1080_00 });
  const late = on(4, { id: 'late', project_id: 'b', overtime_hours: '2' });
  const next = on(6, { id: 'next' });
  expect(lawful([next], [paid, late]).by_law).toMatchObject([{ id: 'next', difference_cents: 0 }]);
  expect(lawful([next], [paid, late]).pay.gross_cents).toBe(480_00);
  expect(lawful([late], [paid, next]).by_law).toMatchObject([{ id: 'late' }, { id: 'paid', difference_cents: 120_00 }]);
});

test('in one date, what was paid goes first, then what is paid now, and what comes later does not move it', () => {
  const nave = on(5, { id: 'a', project_id: 'nave', day_fraction: '0.5', overtime_hours: '9' });
  const casa = on(5, { id: 'b', day_fraction: '0.5', overtime_hours: '2' });
  expect(amounts(lawful([casa], [nave]))).toEqual({ casa: 240_00 + 240_00 });
  expect(amounts(lawful([nave], [{ ...casa, is_paid: true, paid_overtime_cents: 240_00 }]))).toEqual({ nave: 240_00 + 7 * 120_00 + 2 * 180_00 });
  // The same as in one receipt.
  expect(lawful([nave, casa]).pay.gross_cents).toBe(480_00 + 9 * 120_00 + 2 * 180_00);
});

test('a week with days of 2026 pays those as before: captured rate, no rest, and out of the limit', () => {
  const old = on(1, { id: 'old', date: '2026-12-31', overtime_hours: '9', overtime_rate_cents: 50_00 });
  const { pay, by_law } = lawful([old, on(2, { overtime_hours: '9' })], [], false);
  expect(pay).toMatchObject({ full_days: 2, overtime_hours: '18', gross_cents: 480_00 + 9 * 50_00 + 480_00 + 80_00 + 9 * 120_00 });
  expect(by_law.map(({ id }) => id)).toEqual(['2']);
});

test('the rest is asked for only when there are days by law and nobody answered', () => {
  const asks = (day: WeekDay, includes_rest: boolean | null) => needsRestAnswer([day], { rules, includes_rest, days: [day], zone: 'general', trade: null });
  expect([asks(on(4), null), asks(on(4), false), asks(on(4), true), asks(on(4, { date: '2026-12-31' }), null)]).toEqual([true, false, false, false]);
  expect(lawful([on(4)], [], null).pay.gross_cents).toBe(480_00);
});

/** A week of six days at $480 with the rest apart, $3,360, and the loan of $1,000. */
const repay = (days: WeekDay[], more: Partial<Weeks> = {}, loan_cents = 1_000_00, asked?: number) => {
  const { pay } = payOf(days, [{ id: 'a', pending_cents: 1_000_00, loan_cents, given_on: '2027-01-09' }], asked, { rules, includes_rest: false, days, zone: 'general', trade: 'mason', ...more });
  return pay.deductions_cents;
};
const week = (more: Partial<WeekDay> = {}) => [4, 5, 6, 7, 8, 9].map((day) => on(day, more));

test('a loan is returned with 30 % of what goes over the minimum, without counting the extra hours', () => {
  expect([repay(week()), repay(week({ overtime_hours: '1' }))]).toEqual([164_64, 164_64]);
  // Without a trade, the minimum of the zone; at the border it is the higher of both.
  expect(repay(week(), { trade: null })).toBe(276_94);
  expect(repay(week(), { zone: 'border' })).toBe(35_88);
  expect(repay(week({ daily_wage_cents: 401_60 }))).toBe(0);
  // A day of 2026 has no known minimum: nothing of a loan is taken from it.
  expect(repay([...week(), on(3, { id: 'before', date: '2026-12-31' })])).toBe(164_64);
  expect(repay(week(), {}, 1_000_00, 900_00)).toBe(164_64);
});

test('what is on account is taken whole and before the loan, like all of an advance from before', () => {
  expect([repay(week(), {}, 0), repay(week(), {}, 400_00), repay(week(), {}, 400_00, 500_00)]).toEqual([1_000_00, 764_64, 500_00]);
});

test('each day backs one advance, from the oldest, and what no day backs is taken as a loan', () => {
  const taken = (days: WeekDay[], ...advances: OpenAdvance[]) => payOf(days, advances, undefined, { rules, includes_rest: false, days, zone: 'general', trade: 'mason' }).deductions.map((one) => one.amount_cents);
  const given = (id: string, day: number, pending_cents: number): OpenAdvance => ({ id, given_on: `2027-01-0${day}`, pending_cents, loan_cents: 0 });
  // A day is $560 with its rest.
  expect(taken(week(), given('a', 4, 560_00), given('b', 5, 560_00))).toEqual([560_00, 560_00]);
  expect(taken(week(), given('a', 4, 560_00), given('b', 4, 560_00))).toEqual([560_00, 164_64]);
  expect(taken(week(), given('a', 3, 560_00), given('b', 5, 1_120_00))).toEqual([164_64, 1_120_00]);
  // One from before is taken whole and uses up what was earned.
  expect(taken(week(), { id: 'old', pending_cents: 1_000_00, loan_cents: null }, given('b', 5, 1_120_00))).toEqual([1_000_00, 120_00 + 164_64]);
});
