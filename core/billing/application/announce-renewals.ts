import { formatDay } from '@/core/shared/dates';
import { formatMxn } from '@/core/shared/money';
import { activeMembers } from '@/db/access';
import { findClosing } from '@/db/account';
import { recordChange } from '@/db/activity';
import { findAccount, hasRenewalMark, lastConsent, lockAccount, lockRenewal, type RenewalMark } from '@/db/billing';
import { database, type Database } from '@/db/client';
import { mailboxOf } from '@/db/notifications';
import { organizationIds } from '@/db/organizations';
import { addTask, hasTask, type Tasks } from '@/db/tasks';
import { withOrganization, type Transaction } from '@/db/tenant';
import { billingProvider } from '@/lib/server/billing';
import { sendMail } from '@/lib/server/mail';
import { reportError } from '@/lib/server/monitor';
import { renewalOf, type Renewal } from '../domain/billing';
import { plans } from '../domain/plans';
import { settle } from './settle';
import { eachOf } from './stop-and-review';

/** The charge that must be announced now, and the Admins who were not told of it: each total and each day is another one. */
async function pendingOf(tx: Transaction, organizationId: string, now: Date): Promise<{ renewal: Renewal; untold: string[] } | undefined> {
  const account = await findAccount(tx, organizationId);
  const { closes_at, timezone } = await findClosing(tx, organizationId);
  const renewal = account && !closes_at ? renewalOf(account, { timezone, accepted: await lastConsent(tx, organizationId), now }) : undefined;
  if (!renewal) return undefined;
  const untold: string[] = [];
  for (const { userId, role } of await activeMembers(tx)) if (role === 'admin' && userId !== renewal.acceptedBy && !(await hasRenewalMark(tx, organizationId, markOf('sent', userId, renewal)))) untold.push(userId);
  return { renewal, untold };
}
const markOf = (renewal_mail: RenewalMark['renewal_mail'], user_id: string, { day, total_cents }: Renewal): RenewalMark => ({ renewal_mail, user_id, charge_day: day, total_cents });

/** The proof of what was told, and when. The amount is not in the sentence: others read the activity. */
const record = (tx: Transaction, organizationId: string, mark: RenewalMark) =>
  recordChange(tx, {
    organizationId, userId: 'system', action: 'organization.update', entityType: 'organization', entityId: organizationId, after: mark,
    summary: `${mark.renewal_mail === 'sent' ? 'Se avisó por correo' : 'No se avisó por correo con cinco días de anticipación'} a un Admin del cobro del plan del ${formatDay(mark.charge_day)}.`,
  });
/** True the first time that it is known that this Admin was not told in time. */
async function recordLate(tx: Transaction, organizationId: string, userId: string, renewal: Renewal): Promise<boolean> {
  const mark = markOf('late', userId, renewal);
  if (!renewal.isLate || (await hasRenewalMark(tx, organizationId, mark))) return false;
  await record(tx, organizationId, mark);
  return true;
}
const reportLate = () => reportError(new Error('A renewal was not announced in time'));

/** Asks for the email before each charge. Every hour: one that could not leave is asked for again until the day of the charge. */
export async function announceRenewals(db: Database = database(), now = new Date()): Promise<void> {
  const provider = billingProvider();
  if (!provider) return;
  await eachOf(await organizationIds(db), 'billing.renewal', async (id) => {
    const account = await withOrganization(db, id, async (tx) => ((await pendingOf(tx, id, now))?.untold.length ? findAccount(tx, id) : undefined));
    if (!account?.subscription_id) return;
    await settle(provider, account.subscription_id, {}, db).catch(reportError); // the email asks again before it leaves
    const isLate = await withOrganization(db, id, async (tx) => {
      await lockAccount(tx, id); // two at once would ask for two emails
      const pending = await pendingOf(tx, id, now);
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
  const provider = billingProvider();
  const account = await withOrganization(db, organizationId, (tx) => findAccount(tx, organizationId));
  if (!provider || !account?.subscription_id) return;
  if (!(await settle(provider, account.subscription_id, {}, db))) throw new Error('The billing service does not say what it will charge');
  const isLate = await withOrganization(db, organizationId, async (tx) => {
    await lockRenewal(tx, organizationId, userId); // until it is recorded, so another attempt does not write again
    const pending = await pendingOf(tx, organizationId, now);
    const mailbox = pending?.untold.includes(userId) ? await mailboxOf(tx, userId, true) : undefined;
    if (!pending || !mailbox) return false;
    const { renewal } = pending;
    if (renewal.total_cents === null) throw new Error('The total of a renewal is not known');
    const day = formatDay(renewal.day);
    const { name } = plans[renewal.plan];
    await send({
      to: mailbox.email, subject: `Tu plan ${name} se renueva el ${day} · ${mailbox.company}`,
      text: [
        `El ${day} se cobrarán ${formatMxn(BigInt(renewal.total_cents))}, IVA incluido, por el plan ${name} de ${mailbox.company}.`,
        `Si no quieres que se cobre, cancela antes de ese día en «Plan y pago»: ${process.env.APP_URL}/ajustes/plan\nNo hay penalización y el plan sigue activo hasta esa fecha.`,
        'Este aviso llega a cada Admin antes de cada cobro, aunque apagues los avisos por correo.',
      ].join('\n\n'),
    });
    const isLate = await recordLate(tx, organizationId, userId, renewal);
    await record(tx, organizationId, markOf('sent', userId, renewal));
    return isLate;
  });
  if (isLate) reportLate();
}
