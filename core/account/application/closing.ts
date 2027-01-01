import { findClosing } from '@/db/account';
import type { Transaction } from '@/db/tenant';
import { scheduleOf, type Step } from '../domain/schedule';

/** The dates and `is_due` suppose that the erasing is on. */
export type Closing = {
  name: string; closes_at: string | null; erases_at: string | null; /** The day in the time zone of the company. */ erases_on: string | null; step: Step;
  /** Nothing is left to wait for before erasing it. */ is_due: boolean;
  /** Asked before the app kept who asks (migration 0053): it is never erased. */ must_ask_again: boolean;
  has_started: boolean;
};

export async function closingOf(tx: Transaction, id: string, lock = false): Promise<Closing> {
  const { name, timezone, closes_at, closes, week, last, now, has_requester, has_started } = await findClosing(tx, id, lock);
  if (closes === null || !has_requester) return { name, closes_at, erases_at: null, erases_on: null, step: 'asked', is_due: false, must_ask_again: closes !== null, has_started };
  const { step, erasesAt, isDue } = scheduleOf({ closesAt: closes, weekAt: week, lastAt: last, now });
  const erases = new Date(erasesAt);
  return { name, closes_at, erases_at: erases.toISOString(), erases_on: erases.toLocaleDateString('en-CA', { timeZone: timezone }), step, is_due: isDue || has_started, must_ask_again: false, has_started };
}
