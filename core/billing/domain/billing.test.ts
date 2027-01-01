import { expect, test } from 'vitest';
import { consentDay, consentText, firstChargeAt, isSooner, nextChargeAt, standingOf, withTax } from './billing.ts';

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
