import { z } from 'zod';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { AppError } from '@/core/shared/errors';
import { authorize, refuseReadOnly } from '@/core/shared/permissions';
import { findCompany } from '@/db/access';
import { findClosing } from '@/db/account';
import { abandonCheckout, claimCheckout, findConsent, lastConsent, lastResumption, listPayments, lockAccount, openAccount, saveCheckout, saveConsent, saveCustomer, tryCharges, type BillingAccount } from '@/db/billing';
import { database, type Database } from '@/db/client';
import { withOrganization, type Transaction } from '@/db/tenant';
import { billingProvider } from '@/lib/server/billing';
import type { BillingProvider } from '@/lib/server/billing/provider';
import { readFields } from '@/lib/server/fields';
import { createLimit } from '@/lib/server/rate-limit';
import { consentDay, consentText, isSooner, keepingOf, nextChargeAt, withTax } from '../domain/billing';
import { plans, type PlanId } from '../domain/plans';
import { hasEnded, isOwed, refresh, settle } from './settle';
import { getSubscription } from './subscription';

export const problem = 'Revisa los datos de tu plan.';
const input = z.strictObject({
  id: z.uuid(), plan: z.enum(Object.keys(plans) as [PlanId, ...PlanId[]], 'Elige un plan.'), total_cents: z.int(), first_charge_at: z.iso.datetime().nullable(),
  accepts_charges: z.literal(true, 'Para contratar, autoriza el cobro de cada mes.'),
});
const keeping = z.strictObject({ id: z.uuid(), total_cents: z.int(), next_charge_at: z.iso.datetime(), accepts_charges: z.literal(true, 'Para conservar tu plan, autoriza el cobro.') });
const ending = z.strictObject({ ends: z.enum(['period_end', 'now'], 'Di cuándo termina el plan.') });
export const refuse = (message: string) => new AppError('INVALID_TRANSITION', message);
const hired = () => refuse('Ya recibimos tu contratación. Revisa tu plan.');
export const used = () => new AppError('IDEMPOTENCY_CONFLICT', 'Esta solicitud ya se usó. Vuelve a elegir tu plan.');
const tooMany = createLimit(20, 10 * 60 * 1000);
/** Apart, so waiting for a confirmation never stops who wants to pay. */
const tooManyLooks = createLimit(20, 10 * 60 * 1000);

/** Who can end the account can also pay it. That action works without a plan, which is when it is needed most. */
const allow = (person: AuthContext) => authorize(person, 'organization.close');
export function start(person: AuthContext, limit = tooMany): BillingProvider {
  allow(person);
  if (person.isBeingErased) refuseReadOnly(person); // its charges end by themselves
  const provider = billingProvider();
  if (!provider) throw refuse('Todavía no se puede pagar el plan desde la app.');
  limit(person.organizationId);
  return provider;
}

export async function current(provider: BillingProvider, { organizationId, userId }: AuthContext, db: Database, isAlone = false): Promise<BillingAccount> {
  await withOrganization(db, organizationId, (tx) => openAccount(tx, organizationId, userId));
  return (await refresh(provider, organizationId, { userId, isAlone }, db))!;
}
export const changing = () => refuse('Tu plan está cambiando en este momento. Revísalo en un minuto.');
const closing = () => refuse('Pediste cerrar la cuenta. Para tener un plan, primero cancela el cierre.');
/** Nothing starts to be charged to a company that is closing. With `lock`, nobody can ask to close it until this ends. */
export async function stayOpen(tx: Transaction, organizationId: string, lock = false): Promise<void> {
  if ((await findClosing(tx, organizationId, lock)).closes_at) throw closing();
}

/** Where to go to pay. The plan is active only when the provider confirms it. */
export async function hirePlan(person: AuthContext, asked: unknown, ip: string, db: Database = database()): Promise<{ url: string }> {
  const provider = start(person);
  const { id, plan, ...accepted } = readFields(input, asked, problem);
  const { organizationId, userId } = person;
  await withOrganization(db, organizationId, (tx) => stayOpen(tx, organizationId));
  const account = await current(provider, person, db);
  if (account.subscription_id) {
    if (plan !== account.plan) throw refuse('Ya tienes un plan contratado. Cámbialo en Ajustes, en Plan y pago.');
    if (!isOwed(account)) throw refuse(account.status === 'cancelled' ? 'Tu plan está por terminar. Para conservarlo, quita la cancelación.' : 'Ya tienes ese plan.');
    const url = await provider.payLink(account.subscription_id);
    if (!url) throw refuse('Todavía no hay un recibo para pagar. Inténtalo en una hora; si sigue igual, cancela tu plan y contrátalo otra vez.');
    return { url };
  }

  const now = new Date();
  const { name, price_cents } = plans[plan];
  const { tax_cents, total_cents } = withTax(price_cents);
  const first_charge_at = nextChargeAt(account, now);
  if (accepted.total_cents !== total_cents) throw new AppError('VALIDATION_FAILED', problem, { total_cents: 'El precio cambió. Revísalo antes de continuar.' });
  if (isSooner(first_charge_at, accepted.first_charge_at)) throw new AppError('VALIDATION_FAILED', problem, { first_charge_at: 'La fecha del primer cobro cambió. Revísala antes de continuar.' });
  const { timezone } = await findCompany(db, organizationId);
  // Each consent opens one page, and only the last consent of the company can open one.
  const { consent, before } = await withOrganization(db, organizationId, async (tx) => {
    await stayOpen(tx, organizationId, true);
    const before = (await lockAccount(tx, organizationId))!;
    if (before.subscription_id) throw hired();
    const { consent, isNew } = await saveConsent(tx, { id, organizationId, userId, plan, subtotal_cents: price_cents, tax_cents, total_cents, first_charge_at, accepted_text: consentText({ name, total_cents }, consentDay(first_charge_at, timezone, now)), ip_address: ip });
    if (!consent || consent.plan !== plan || consent.total_cents !== total_cents) throw new AppError('IDEMPOTENCY_CONFLICT', 'Esta solicitud ya se usó con otros datos.');
    if (isNew) await claimCheckout(tx, organizationId, id);
    // The provider forgets a request in a day, and then it would open another page.
    else if (before.checkout_consent_id !== id || (!before.checkout_url && !consent.is_recent)) throw used();
    return { consent, before: isNew ? { ...before, checkout_url: null } : before };
  });
  if (before.checkout_id && before.checkout_url) {
    if (!(await provider.findCheckout(before.checkout_id)).isOpen) throw used();
    return { url: before.checkout_url };
  }

  // Two that could be paid would charge twice.
  const paid = before.checkout_id && (await provider.dropCheckout(before.checkout_id));
  if (paid && !(await hasEnded(provider, paid, userId, db))) throw hired();
  const customerId = account.customer_id ?? (await saveCustomerOf(provider, organizationId, db));
  const checkout = await provider.startCheckout({ id, plan, name, totalCents: total_cents, customerId, organizationId, firstChargeAt: consent.first_charge_at });
  const save = async (tx: Transaction) => {
    await stayOpen(tx, organizationId, true);
    if (!(await saveCheckout(tx, organizationId, id, checkout))) throw refuse('Alguien más está contratando un plan en este momento. Revisa tu plan.');
  };
  try {
    await withOrganization(db, organizationId, save);
  } catch (error) {
    // The same request may have saved this same page: then it is of whoever got its address.
    if (await withOrganization(db, organizationId, (tx) => abandonCheckout(tx, organizationId, id, checkout.id))) await provider.dropCheckout(checkout.id);
    throw error;
  }
  if (checkout.subscriptionId) await settle(provider, checkout.subscriptionId, { userId }, db);
  return { url: checkout.url };
}
const saveCustomerOf = async (provider: BillingProvider, organizationId: string, db: Database): Promise<string> => {
  const made = await provider.createCustomer(organizationId);
  return withOrganization(db, organizationId, (tx) => saveCustomer(tx, organizationId, made));
};

/** Asks the provider for the plan of the company, or for the page that it opened. Only what is saved here says which. */
export async function refreshPlan(person: AuthContext, db: Database = database()) {
  await refresh(start(person, tooManyLooks), person.organizationId, { userId: person.userId }, db);
  return getSubscription(person, db);
}

/**
 * Nothing else is charged. What was paid lasts until its end; what is owed ends now, or the provider would keep trying to charge it.
 * `ends` is what the person read: if it would be something else, nothing is cancelled and they decide again.
 */
export async function cancelPlan(person: AuthContext, asked: unknown, db: Database = database()) {
  const provider = start(person);
  const { ends } = readFields(ending, asked, problem);
  await db.transaction(async (lock) => { // a difference could be being charged
    if (!(await tryCharges(lock, person.organizationId))) throw changing();
    const account = await current(provider, person, db, true);
    if (!account.subscription_id) throw refuse('No tienes un plan contratado.');
    if (account.status === 'cancelled') return;
    if (ends !== (isOwed(account) ? 'now' : 'period_end')) throw refuse(isOwed(account) ? 'Hay un cobro pendiente: si cancelas, tu plan terminaría en este momento. Revísalo antes de continuar.' : 'Ya no hay un cobro pendiente: si cancelas, tu plan sigue hasta el final de lo pagado. Revísalo antes de continuar.');
    await provider.cancel(account.subscription_id, ends);
    await settle(provider, account.subscription_id, { userId: person.userId, isAlone: true }, db);
  });
  return getSubscription(person, db);
}

/**
 * Until the paid period ends; later, the plan is hired again. The day and the total of the next charge are what the person read and accepts,
 * so it comes on its day though it is close. Nobody else changes or moves the charges of the company meanwhile.
 */
export async function keepPlan(person: AuthContext, asked: unknown, ip: string, db: Database = database()) {
  const provider = start(person);
  const { id, ...read } = readFields(keeping, asked, problem);
  const { organizationId, userId } = person;
  const inCompany = <Result>(work: (tx: Transaction) => Promise<Result>) => withOrganization(db, organizationId, work);
  await db.transaction(async (lock) => { // only for the lock: the consent must stay whatever happens later
    if (!(await tryCharges(lock, organizationId))) throw changing();
    await inCompany((tx) => stayOpen(tx, organizationId));
    const account = await current(provider, person, db, true);
    const subscriptionId = account.subscription_id;
    if (!subscriptionId) throw refuse('Tu plan ya terminó. Puedes contratarlo de nuevo.');
    if (account.status !== 'cancelled') return; // it was already done
    const { timezone } = await findCompany(db, organizationId);
    await inCompany(async (tx) => {
      await stayOpen(tx, organizationId, true);
      const keep = keepingOf(account, await lastConsent(tx, organizationId, account.hired_total_cents), timezone, new Date());
      if (!keep) throw refuse('No pudimos saber cuánto cobra tu plan. Inténtalo más tarde.');
      const { consent_text, next_charge_at, ...amounts } = keep;
      if (read.total_cents !== keep.total_cents) throw new AppError('VALIDATION_FAILED', problem, { total_cents: 'El monto cambió. Revísalo antes de continuar.' });
      if (Date.parse(read.next_charge_at) !== Date.parse(next_charge_at)) throw new AppError('VALIDATION_FAILED', problem, { next_charge_at: 'La fecha del siguiente cobro cambió. Revísala antes de continuar.' });
      const before = await findConsent(tx, organizationId, id);
      const resumed = await lastResumption(tx, organizationId);
      // One that already kept it does not take back a later cancelling.
      if (before && (!before.is_last || !before.is_recent || before.accepted_text !== consent_text || (resumed && Date.parse(resumed) >= Date.parse(before.accepted_at)))) throw used();
      if (!before && !(await saveConsent(tx, { id, organizationId, userId, ...amounts, first_charge_at: next_charge_at, accepted_text: consent_text, ip_address: ip })).isNew) throw used();
    });
    await provider.resume(subscriptionId);
    // Who asked to close meanwhile found it still cancelled. Who asks from now on finds it active, and cancels it.
    const { closes_at } = await inCompany((tx) => findClosing(tx, organizationId));
    if (closes_at) await provider.cancel(subscriptionId, 'period_end');
    await settle(provider, subscriptionId, { userId, isAlone: true }, db);
    if (closes_at) throw closing();
  });
  return getSubscription(person, db);
}

/** What was charged, the latest first. They stay when the plan ends. */
export async function getPayments(person: AuthContext, db: Database = database()) {
  allow(person);
  return { items: await withOrganization(db, person.organizationId, (tx) => listPayments(tx, person.organizationId)) };
}
