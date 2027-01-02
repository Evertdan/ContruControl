import type { AuthContext } from '@/core/access/application/get-auth-context';
import { formatDay, todayIn } from '@/core/shared/dates';
import { formatMxn } from '@/core/shared/money';
import { permissions } from '@/core/shared/permissions';
import { activeMembers } from '@/db/access';
import { findClosing } from '@/db/account';
import { recordChange } from '@/db/activity';
import { findAccount, firstChargeAt, hasRenewalMark, lastConsent, lastResumption, lockAccount, lockRenewal, wasAnnounced, type RenewalMark } from '@/db/billing';
import { database, type Database } from '@/db/client';
import { mailboxOf } from '@/db/notifications';
import { organizationIds } from '@/db/organizations';
import { addTask, hasTask, type Tasks } from '@/db/tasks';
import { withOrganization, type Transaction } from '@/db/tenant';
import { billingProvider } from '@/lib/server/billing';
import type { BillingProvider } from '@/lib/server/billing/provider';
import { sendMail } from '@/lib/server/mail';
import { reportError } from '@/lib/server/monitor';
import { canWait, postponedTo, renewalOf, type Renewal } from '../domain/billing';
import { plans } from '../domain/plans';
import { settle } from './settle';
import { eachOf } from './stop-and-review';

type Pending = { renewal: Renewal; /** The Admins who were not told of it: each total and each day is another one. */ untold: string[]; /** Nobody was told in time, so it has to wait. */ move?: { from: string; to: string }; /** It cannot wait any more, and that was not said yet. */ isLast: boolean };
/** The charge that must be announced now. */
async function pendingOf(tx: Transaction, organizationId: string, now: Date): Promise<Pending | undefined> {
  const account = await findAccount(tx, organizationId);
  const { closes_at, timezone } = await findClosing(tx, organizationId);
  const renewal = account && !closes_at ? renewalOf(account, { timezone, accepted: await lastConsent(tx, organizationId, account.hired_total_cents), now }) : undefined;
  if (!renewal) return undefined;
  const admins = (await activeMembers(tx)).filter(({ role }) => role === 'admin');
  const untold: string[] = [];
  for (const { userId } of admins) if (userId !== renewal.acceptedBy && !(await hasRenewalMark(tx, organizationId, markOf('sent', userId, renewal)))) untold.push(userId);
  const from = account!.current_period_ends_at!;
  const mustWait = renewal.isLate && admins.length > 0 && !(await wasAnnounced(tx, organizationId, markOf('sent', '', renewal)));
  const firstAt = mustWait ? await firstChargeAt(tx, organizationId, from) : undefined;
  const to = mustWait ? postponedTo(from, { timezone, resumedAt: await lastResumption(tx, organizationId), firstAt, now }) : undefined;
  const isLast = firstAt !== undefined && !canWait(from, { timezone, firstAt }) && !(await hasRenewalMark(tx, organizationId, limitOf(renewal)));
  return { renewal, untold, ...(to && { move: { from, to } }), isLast };
}
/** The charge that waits because no email of it left, for who can do something about it. */
export async function postponedCharge(tx: Transaction, { role, organizationId }: Pick<AuthContext, 'role' | 'organizationId'>, now = new Date()): Promise<{ day: string; total_cents: number | null } | null> {
  const account = permissions['organization.close'][role] ? await findAccount(tx, organizationId) : undefined;
  const charge = account?.subscription_id ? account.current_period_ends_at : null;
  if (!charge || !(await firstChargeAt(tx, organizationId, charge))) return null;
  const { closes_at, timezone } = await findClosing(tx, organizationId);
  const renewal = closes_at ? undefined : renewalOf(account!, { timezone, now });
  // An email of that day left, so they arrive, also if the total changed later.
  if (!renewal || (await wasAnnounced(tx, organizationId, { charge_day: renewal.day, total_cents: null }, true))) return null;
  return { day: renewal.day, total_cents: renewal.total_cents };
}
/** The time goes on while others answer: an email can leave on the next day. */
const clockFrom = (now: Date) => { const started = performance.now(); return () => new Date(now.getTime() + performance.now() - started); };
const markOf = (renewal_mail: RenewalMark['renewal_mail'], user_id: string, { day, total_cents }: Renewal): RenewalMark => ({ renewal_mail, user_id, charge_day: day, total_cents });
/** Said once, also if the amount changes later. */
const limitOf = (renewal: Renewal) => markOf('limit', 'system', { ...renewal, total_cents: null });

const sentences: Record<RenewalMark['renewal_mail'], (day: string, to: string) => string> = {
  sent: (day) => `Se avisó por correo a un Admin del cobro del plan del ${day}.`,
  late: (day) => `No se avisó por correo con cinco días de anticipación a un Admin del cobro del plan del ${day}.`,
  moved: (day, to) => `Se pidió posponer el cobro del plan del ${day} al ${to} para avisar por correo con cinco días de anticipación.`,
  limit: (day) => `El cobro del plan del ${day} ya no se pospone: esperó 15 días sin que se pudiera avisar por correo.`,
};
/** The proof of what was told, and when. The amount is not in the sentence: others read the activity. */
const record = (tx: Transaction, organizationId: string, mark: RenewalMark) =>
  recordChange(tx, {
    organizationId, userId: 'system', action: 'organization.update', entityType: 'organization', entityId: organizationId, after: mark,
    summary: sentences[mark.renewal_mail](formatDay(mark.charge_day), mark.moved_to ? formatDay(mark.moved_to) : ''),
  });
/** True the first time that it is known that this Admin was not told in time. */
async function recordLate(tx: Transaction, organizationId: string, userId: string, renewal: Renewal): Promise<boolean> {
  const mark = markOf('late', userId, renewal);
  if (!renewal.isLate || (await hasRenewalMark(tx, organizationId, mark))) return false;
  await record(tx, organizationId, mark);
  return true;
}
const reportLate = () => reportError(new Error('A renewal was not announced in time'));

/**
 * Asks the provider what it will charge. While nobody was told in time, that charge is moved as much as an email sent now needs: once a day at
 * most, since tomorrow it is late again only if no email left. It is asked for again with the lock, so whoever waited, or comes after one that
 * could not save its move, sees the new date. If it is not moved it is reported, and the email says the date that it has.
 */
async function settleInTime(provider: BillingProvider, organizationId: string, subscriptionId: string, clock: () => Date, db: Database): Promise<boolean> {
  const ask = (isAlone = false) => settle(provider, subscriptionId, { isAlone }, db);
  const look = () => withOrganization(db, organizationId, (tx) => pendingOf(tx, organizationId, clock()));
  if (!(await ask())) return false;
  const first = await look();
  if (!first?.move && !first?.isLast) return true;
  return db.transaction(async (lock) => { // only for the lock: what is saved must stay whatever happens later
    await lockRenewal(lock, organizationId, 'charge');
    if (!(await ask(true))) return false;
    const { move, isLate, isLast } = await withOrganization(db, organizationId, async (tx) => {
      const pending = await pendingOf(tx, organizationId, clock());
      if (pending?.isLast) await record(tx, organizationId, limitOf(pending.renewal));
      if (!pending?.move) return { isLate: false, isLast: pending?.isLast };
      const { renewal, untold, move } = pending;
      let isLate = false;
      for (const userId of untold) if (await recordLate(tx, organizationId, userId, renewal)) isLate = true;
      const mark = { ...markOf('moved', 'system', renewal), charge_at: move.from, moved_to: todayIn((await findClosing(tx, organizationId)).timezone, new Date(move.to)) };
      if (!(await hasRenewalMark(tx, organizationId, mark))) await record(tx, organizationId, mark);
      return { move, isLate };
    });
    if (isLate) reportLate();
    if (isLast) reportError(new Error('A charge that could not be announced reached the last day that it can wait'));
    if (!move) return true;
    await provider.postpone(subscriptionId, move.from, move.to).catch(reportError); // it may have done it without answering
    if (!(await ask(true))) return false;
    if ((await look())?.move) reportError(new Error('A charge that was not announced in time was not moved'));
    return true;
  });
}

/** Asks for the email before each charge. Every hour: one that could not leave is asked for again until the day of the charge. */
export async function announceRenewals(db: Database = database(), now = new Date()): Promise<void> {
  const provider = billingProvider();
  if (!provider) return;
  const clock = clockFrom(now);
  await eachOf(await organizationIds(db), 'billing.renewal', async (id) => {
    const account = await withOrganization(db, id, async (tx) => {
      const pending = await pendingOf(tx, id, clock());
      return pending?.untold.length || pending?.move || pending?.isLast ? findAccount(tx, id) : undefined;
    });
    if (!account?.subscription_id) return;
    await settleInTime(provider, id, account.subscription_id, clock, db).catch(reportError); // the email asks again before it leaves
    const isLate = await withOrganization(db, id, async (tx) => {
      await lockAccount(tx, id); // two at once would ask for two emails
      const pending = await pendingOf(tx, id, clock());
      let isLate = false;
      for (const userId of pending?.untold ?? []) {
        if (await recordLate(tx, id, userId, pending!.renewal)) isLate = true;
        if (!(await hasTask(tx, 'renewal.mail', { organizationId: id, userId }))) await addTask(tx, 'renewal.mail', { organizationId: id, userId });
      }
      return isLate;
    });
    if (isLate) reportLate();
  });
}

/** Writes to one Admin what will be charged, as the provider says now. If anything fails nothing is recorded, and it is tried again. */
export async function sendRenewalMail({ organizationId, userId }: Tasks['renewal.mail'], db: Database = database(), send = sendMail, now = new Date()): Promise<void> {
  const [provider, clock] = [billingProvider(), clockFrom(now)];
  const account = await withOrganization(db, organizationId, (tx) => findAccount(tx, organizationId));
  if (!provider || !account?.subscription_id) return;
  if (!(await settleInTime(provider, organizationId, account.subscription_id, clock, db))) throw new Error('The billing service does not say what it will charge');
  const isLate = await withOrganization(db, organizationId, async (tx) => {
    await lockRenewal(tx, organizationId, userId); // until it is recorded, so another attempt does not write again
    const pending = await pendingOf(tx, organizationId, clock());
    const mailbox = pending?.untold.includes(userId) ? await mailboxOf(tx, userId, true) : undefined;
    if (!pending || !mailbox) return false;
    const { renewal } = pending;
    // Without it an email still gives the five days: if none left, the charge would wait for ever.
    if (renewal.total_cents === null) reportError(new Error('The total of a renewal is not known'));
    const day = formatDay(renewal.day);
    const { name } = plans[renewal.plan];
    const from = renewal.from && plans[renewal.from].name;
    await send({
      to: mailbox.email, subject: `Tu plan ${from ? `cambia a ${name}` : `${name} se renueva`} el ${day} · ${mailbox.company}`,
      text: [
        `${renewal.total_cents === null
          ? `El ${day} se renueva el plan ${name} de ${mailbox.company} y se hará el cobro. Todavía no podemos confirmar el total.`
          : `El ${day} se cobrarán ${formatMxn(BigInt(renewal.total_cents))}, IVA incluido, por el plan ${name} de ${mailbox.company}.`}${from ? ` Ese día tu plan cambia de ${from} a ${name}.` : ''}`,
        `Si no quieres que se cobre, cancela antes de ese día en «Plan y pago»: ${process.env.APP_URL}/ajustes/plan\nNo hay penalización y el plan sigue activo hasta esa fecha.`,
        'Este aviso llega a cada Admin antes de cada cobro, aunque apagues los avisos por correo.',
      ].join('\n\n'),
    });
    const sent = (await pendingOf(tx, organizationId, clock()))?.renewal ?? { ...renewal, isLate: true }; // it may have left after midnight
    const wasLate = sent.isLate || sent.day !== renewal.day;
    const isLate = await recordLate(tx, organizationId, userId, { ...renewal, isLate: wasLate });
    await record(tx, organizationId, { ...markOf('sent', userId, renewal), on_time: !wasLate });
    return isLate;
  });
  if (isLate) reportLate();
}
