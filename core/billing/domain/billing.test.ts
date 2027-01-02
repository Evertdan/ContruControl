import { expect, test } from 'vitest';
import { consentDay, consentText, differenceOf, firstChargeAt, isSooner, nextChargeAt, postponedTo, standingOf, withTax } from './billing.ts';

const now = new Date('2027-01-10T12:00:00Z');
const paid = { state: 'paid', startsAt: '2027-01-05T00:00:00Z', endsAt: '2027-02-05T00:00:00Z', cancelsAt: null, failedAt: null, endedAt: null } as const;

test('each plan is charged with its VAT', () => {
  expect([399_00, 1_199_00, 2_999_00].map(withTax)).toEqual([{ tax_cents: 63_84, total_cents: 462_84 }, { tax_cents: 191_84, total_cents: 1_390_84 }, { tax_cents: 479_84, total_cents: 3_478_84 }]);
});

test('the first charge is at the end of the trial, never sooner', () => {
  expect(firstChargeAt('2027-01-28T12:00:00Z', now)).toBe('2027-01-28T12:00:00Z');
  expect([firstChargeAt(null, now), firstChargeAt('2027-01-10T12:00:00Z', now)]).toEqual([null, null]);
  // The provider asks for two days or more.
  expect(firstChargeAt('2027-01-11T00:00:00Z', now)).toBe('2027-01-12T13:00:00Z');
});

test('the consent says how much, how often, since when and how to cancel', () => {
  expect(consentText({ name: 'Constructora', total_cents: 1_390_84 }, '2027-01-28')).toBe(
    'Autorizo que se cobren cada mes a mi tarjeta $1,390.84, IVA incluido, por el plan Constructora, desde el 28 ene 2027. Puedo cancelar en la app en cualquier momento y sin penalización: ya no habrá más cobros y el servicio sigue hasta el final del mes pagado.');
});

test('a bigger plan costs the difference of the days that are left, on the month that was paid', () => {
  const cost = (running: object, month: { startsAt: string; endsAt: string } | undefined = paid) => { const { days, total_cents } = differenceOf(1_390_84, 2_999_00, { ...paid, ...running }, month, now); return [days, total_cents]; };
  // 31 days, and the 26th from the end already started: 1,800 pesos and VAT for a whole month.
  expect(cost({})).toEqual([26, 1_751_23]);
  expect(cost({ endsAt: '2027-01-10T12:00:01Z' })).toEqual([1, 67_35]);
  expect(cost({ startsAt: '2027-01-10T12:00:00Z', endsAt: '2027-02-10T12:00:00Z' }, { startsAt: '2026-12-10T12:00:00Z', endsAt: '2027-01-10T12:00:00Z' })).toEqual([31, 2_088_00]);
  // Postponed: the trial that moved the charge is not the month.
  expect(cost({ startsAt: '2027-01-08T00:00:00Z', endsAt: '2027-01-15T00:00:00Z', isTrial: true }, { startsAt: '2026-12-12T00:00:00Z', endsAt: '2027-01-12T00:00:00Z' })).toEqual([5, 336_77]);
  expect(differenceOf(1_390_84, 2_999_00, { ...paid, isTrial: true }, undefined, now)).toEqual({ days: 26, subtotal_cents: 0, tax_cents: 0, total_cents: 0 });
  // Its first charge is still being made: it is not free.
  expect(differenceOf(1_390_84, 2_999_00, paid, undefined, now).total_cents).toBe(1_751_23);
  expect(differenceOf(9_999_00, 2_999_00, paid, paid, now).total_cents).toBe(0);
});

test('what the provider says becomes a state with its dates', () => {
  expect(standingOf(paid, null, now)).toEqual({ status: 'active', current_period_ends_at: paid.endsAt, grace_ends_at: null });
  expect(standingOf({ ...paid, cancelsAt: paid.endsAt }, null, now)).toEqual({ status: 'cancelled', current_period_ends_at: paid.endsAt, grace_ends_at: null });
  expect(standingOf({ ...paid, state: 'over', endedAt: '2027-01-09T00:00:00Z' }, null, now)).toEqual({ status: 'cancelled', current_period_ends_at: '2027-01-09T00:00:00Z', grace_ends_at: null });
  const unpaid = { ...paid, state: 'unpaid', failedAt: '2027-01-05T01:00:00Z' } as const;
  const waiting = { status: 'past_due', current_period_ends_at: paid.startsAt, grace_ends_at: '2027-01-12T01:00:00.000Z' };
  expect(standingOf(unpaid, null, now)).toEqual(waiting);
  // The next failure keeps the first dates.
  const kept = { current_period_ends_at: '2027-01-01T00:00:00Z', grace_ends_at: '2027-01-08T00:00:00Z' };
  expect(standingOf(unpaid, kept, now)).toEqual({ status: 'read_only', ...kept });
  expect(standingOf(unpaid, { ...kept, grace_ends_at: null }, now)).toEqual(waiting);
});

test('the next charge is the renewal, the end of the trial or now, and it is never sooner than what was read', () => {
  const account = { plan: 'trial', status: 'trialing', trial_ends_at: '2027-01-28T12:00:00Z', current_period_ends_at: '2027-02-05T00:00:00Z', grace_ends_at: null, subscription_id: null };
  expect(nextChargeAt(account, now)).toBe('2027-01-28T12:00:00Z');
  expect(nextChargeAt({ ...account, subscription_id: 'sub_1' }, now)).toBe('2027-02-05T00:00:00Z');
  expect(nextChargeAt({ ...account, plan: 'builder', status: 'cancelled' }, now)).toBeNull();
  const [soon, late] = ['2027-01-20T00:00:00Z', '2027-01-21T00:00:00Z'];
  expect([isSooner(soon, late), isSooner(null, late), isSooner(late, soon), isSooner(soon, soon), isSooner(soon, null)]).toEqual([true, true, false, false, false]);
  expect([consentDay('2027-01-28T03:00:00Z', 'America/Mexico_City', now), consentDay(null, 'America/Mexico_City', now)]).toEqual(['2027-01-27', '2027-01-10']);
});

test('a charge is moved to the same hour of the first day that leaves five, unless it is about to come or the plan was just resumed', () => {
  const to = (charge: string, when: string, resumedAt?: string, timezone = 'America/Mexico_City') => postponedTo(charge, { timezone, resumedAt, now: new Date(when) });
  expect(to('2027-01-13T12:00:00Z', '2027-01-10T12:00:00Z')).toBe('2027-01-15T12:00:00.000Z');
  // In Mexico it is still the 9th, and the charge is at 23:00 of the 12th.
  expect(to('2027-01-13T05:00:00Z', '2027-01-10T04:00:00Z')).toBe('2027-01-15T05:00:00.000Z');
  // The clocks go back on November 7th: the same hour in UTC would be the day before.
  expect(to('2027-11-06T07:30:00Z', '2027-11-03T12:00:00Z', undefined, 'America/Tijuana')).toBe('2027-11-09T07:30:00.000Z');
  expect([to('2027-01-10T12:01:59Z', '2027-01-10T12:00:00Z'), to('2027-01-13T12:00:00Z', '2027-01-10T12:00:00Z', '2027-01-09T12:00:00Z')]).toEqual([undefined, undefined]);
  expect(to('2027-01-13T12:00:00Z', '2027-01-10T12:00:00Z', '2027-01-08T12:00:00Z')).toBe('2027-01-15T12:00:00.000Z');
});

test('a charge waits 15 calendar days of the company since its first date, and not 16', () => {
  const to = (charge: string, when: string, timezone = 'America/Mexico_City') => postponedTo(charge, { timezone, firstAt: '2027-01-10T05:00:00Z', now: new Date(when) });
  expect(to('2027-01-24T05:00:00Z', '2027-01-20T12:00:00Z')).toBe('2027-01-25T05:00:00.000Z');
  expect(to('2027-01-25T05:00:00Z', '2027-01-21T12:00:00Z')).toBeUndefined();
  // Without tasks for days, it goes as far as it can and no more.
  expect(to('2027-01-22T05:00:00Z', '2027-01-21T12:00:00Z')).toBe('2027-01-25T05:00:00.000Z');
  // The clocks go forward on March 14th: with 15 days of 24 hours the first one would already be the 16th.
  const spring = (charge: string) => postponedTo(charge, { timezone: 'America/Tijuana', firstAt: '2027-03-06T07:30:00Z', now: new Date('2027-03-17T12:00:00Z') });
  expect([spring('2027-03-20T07:30:00Z'), spring('2027-03-20T06:30:00Z')]).toEqual([undefined, '2027-03-21T06:30:00.000Z']);
  // And a day of 23 hours would go from the 14th to the 16th.
  expect(postponedTo('2027-03-14T07:30:00Z', { timezone: 'America/Tijuana', firstAt: '2027-02-28T07:30:00Z', now: new Date('2027-03-12T12:00:00Z') })).toBeUndefined();
});
