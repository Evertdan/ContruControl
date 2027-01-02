import { z } from 'zod';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { AppError } from '@/core/shared/errors';
import { findCompany } from '@/db/access';
import { findClosing } from '@/db/account';
import { recordChange } from '@/db/activity';
import { findConsent, saveConsent, tryCharges, type BillingAccount } from '@/db/billing';
import { database, type Database } from '@/db/client';
import { withOrganization } from '@/db/tenant';
import type { BillingProvider } from '@/lib/server/billing/provider';
import { readFields } from '@/lib/server/fields';
import { reportError } from '@/lib/server/monitor';
import { createLimit } from '@/lib/server/rate-limit';
import { consentDay, differenceOf, lowerText, partsOf, upgradeText, withTax } from '../domain/billing';
import { isBigger, plans, type PlanId } from '../domain/plans';
import { changing, current, problem, refuse, start, stayOpen, used } from './hire';
import { isOwed, settle } from './settle';
import { getSubscription } from './subscription';

const plan = z.enum(Object.keys(plans) as [PlanId, ...PlanId[]], 'Elige un plan.');
const input = z.strictObject({
  id: z.uuid(), plan, due_cents: z.int(), total_cents: z.int(), next_charge_at: z.iso.datetime(),
  accepts_charges: z.literal(true, 'Para cambiar de plan, autoriza el cobro.'),
});
const tooManyPreviews = createLimit(40, 10 * 60 * 1000);
/** The provider could be charging the month while the plan changes. */
const QUIET = 5 * 60 * 1000;

/** What changing to this plan costs today and then each month, as the provider has the plan now. */
async function quoteOf(provider: BillingProvider, person: AuthContext, account: BillingAccount, to: PlanId, db: Database) {
  const { subscription_id, status, current_period_ends_at: next_charge_at } = account;
  if (!subscription_id || !next_charge_at) throw refuse('No tienes un plan contratado. Elige uno para contratarlo.');
  if (status === 'cancelled') throw refuse('Tu plan está por terminar. Para cambiarlo, primero quita la cancelación.');
  if (isOwed(account)) throw refuse('Hay un cobro pendiente. Para cambiar de plan, primero págalo.');
  const now = new Date();
  const remote = await provider.read(subscription_id);
  if (!remote?.totalCents) throw refuse('No pudimos saber cuánto cobra tu plan. Inténtalo más tarde.');
  const isSame = to === account.plan;
  if (isSame && !remote.next) throw refuse('Ya tienes ese plan.');
  if (to === remote.next?.plan) throw refuse(`Tu plan ya cambia a ${plans[to].name} en el siguiente cobro.`);
  if (Date.parse(next_charge_at) - now.getTime() < QUIET) throw refuse('Tu plan se está renovando en este momento. Inténtalo en unos minutos.');
  const { name, price_cents } = plans[to];
  const { timezone } = await findCompany(db, person.organizationId);
  const day = consentDay(next_charge_at, timezone, now);
  if (!isBigger(to, account.plan)) {
    // Who takes it back keeps the price that they hired.
    const amounts = isSame ? partsOf(remote.totalCents) : { subtotal_cents: price_cents, ...withTax(price_cents) };
    const consent_text = lowerText({ name, total_cents: amounts.total_cents }, isSame ? undefined : plans[account.plan as PlanId].name, day);
    return { plan: to, name, starts_at: isSame ? null : next_charge_at, due: partsOf(0), days_left: 0, ...amounts, next_charge_at, consent_text };
  }
  const month = (await provider.payments(remote)).find(({ upgradeId }) => !upgradeId);
  const { days, ...due } = differenceOf(remote.totalCents, price_cents, remote, month, now);
  const amounts = { subtotal_cents: price_cents, ...withTax(price_cents) };
  const consent_text = upgradeText({ name, total_cents: amounts.total_cents }, { total_cents: due.total_cents, days }, day);
  return { plan: to, name, /** Null is at once. */ starts_at: null, due, days_left: days, ...amounts, next_charge_at, consent_text };
}

/** What the person must read before changing. Nothing changes. */
export async function previewChange(person: AuthContext, asked: unknown, db: Database = database()) {
  const provider = start(person, tooManyPreviews);
  const { plan: to } = readFields(z.strictObject({ plan }), asked, problem);
  await withOrganization(db, person.organizationId, (tx) => stayOpen(tx, person.organizationId));
  return quoteOf(provider, person, await current(provider, person, db), to, db);
}

/**
 * Charges the difference that was accepted and then gives a bigger plan; a smaller one starts with the next charge. Nobody else changes or moves the charges of the company meanwhile. If this
 * stops after charging, `settle` gives the plan: the notice of that payment starts it or, without one, the daily review.
 */
export async function changePlan(person: AuthContext, asked: unknown, ip: string, db: Database = database()) {
  const provider = start(person);
  const { id, plan: to, ...accepted } = readFields(input, asked, problem);
  const { organizationId, userId } = person;
  await db.transaction(async (lock) => { // only for the lock: the consent must stay whatever happens later
    if (!(await tryCharges(lock, organizationId))) throw changing();
    const before = await withOrganization(db, organizationId, async (tx) => { await stayOpen(tx, organizationId); return findConsent(tx, organizationId, id); });
    if (before && (before.plan !== to || before.total_cents !== accepted.total_cents)) throw new AppError('IDEMPOTENCY_CONFLICT', 'Esta solicitud ya se usó con otros datos.');
    if (before && !before.is_last) throw used();
    const account = await current(provider, person, db, true);
    if (before && account.hired_total_cents === before.total_cents && !isBigger(to, account.plan)) return; // it was already done
    const quote = await quoteOf(provider, person, account, to, db);
    if (before && (!before.is_recent || before.accepted_text !== quote.consent_text)) throw used();
    const { due, subtotal_cents, tax_cents, total_cents, next_charge_at, consent_text } = quote;
    if (accepted.due_cents !== due.total_cents || accepted.total_cents !== total_cents) throw new AppError('VALIDATION_FAILED', problem, { [accepted.due_cents !== due.total_cents ? 'due_cents' : 'total_cents']: 'El monto cambió. Revísalo antes de continuar.' });
    if (Date.parse(next_charge_at) !== Date.parse(accepted.next_charge_at)) throw new AppError('VALIDATION_FAILED', problem, { next_charge_at: 'La fecha del siguiente cobro cambió. Revísala antes de continuar.' });
    const consent = before ?? (await withOrganization(db, organizationId, async (tx) => {
      await stayOpen(tx, organizationId, true);
      const { consent, isNew } = await saveConsent(tx, { id, organizationId, userId, plan: to, subtotal_cents, tax_cents, total_cents, first_charge_at: next_charge_at, accepted_text: consent_text, ip_address: ip });
      if (!consent || !isNew) throw used();
      return consent;
    }));
    if (!isBigger(to, account.plan)) {
      await provider.changeNext(account.subscription_id!, { plan: to, name: quote.name, totalCents: total_cents });
      await settle(provider, account.subscription_id!, { userId, isAlone: true }, db);
      const summary = quote.starts_at ? `El plan cambiará a ${quote.name} en el siguiente cobro.` : `El plan sigue siendo ${quote.name}.`;
      return withOrganization(db, organizationId, (tx) => recordChange(tx, { organizationId, userId, action: 'organization.update', entityType: 'organization', entityId: organizationId, summary, after: { next_plan: to } }));
    }
    const order = { id, plan: to, name: quote.name, totalCents: total_cents, customerId: account.customer_id!, dueCents: due.total_cents, startsAt: consent.accepted_at, endsAt: consent.first_charge_at! };
    // Both may have been asked for since the amount was calculated, the cancelling also at the provider.
    const isEnding = async () => { const now = await provider.read(account.subscription_id!); return !now || now.cancelsAt !== null || now.endedAt !== null; };
    if (await isEnding()) throw refuse('Tu plan está por terminar. Para cambiarlo, primero quita la cancelación.');
    await withOrganization(db, organizationId, (tx) => stayOpen(tx, organizationId));
    const isPaid = await provider.upgrade(account.subscription_id!, order);
    if (isPaid === null) throw used();
    if (!isPaid) throw refuse('No se pudo cobrar la diferencia: tu banco rechazó la tarjeta o pide confirmar el pago. No se cobró nada y tu plan sigue igual.');
    // Who closes meanwhile keeps the plan that they paid until its end, and nothing else is charged. Giving the money back is for a person to decide.
    const { closes_at } = await withOrganization(db, organizationId, (tx) => findClosing(tx, organizationId));
    const isOver = await isEnding();
    if (closes_at && !isOver) await provider.cancel(account.subscription_id!, 'period_end');
    if ((closes_at || isOver) && due.total_cents > 0) reportError(new Error('A difference was charged for a plan that is ending'));
    await settle(provider, account.subscription_id!, { userId, isAlone: true }, db);
  });
  return getSubscription(person, db);
}
