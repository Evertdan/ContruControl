import { database, type Database } from '@/db/client';
import { mailboxOf, unreadAmong } from '@/db/notifications';
import type { Tasks } from '@/db/tasks';
import { withOrganization } from '@/db/tenant';
import { sendMail } from '@/lib/server/mail';
import { titleOf } from './push';

/** Writes what is still unread, all in one email. The preference is read again: they may have turned it off meanwhile. */
export async function sendNoticeMail({ organizationId, userId, noticeIds }: Tasks['notification.mail'], db: Database = database(), send: typeof sendMail | undefined = process.env.SMTP_URL ? sendMail : undefined): Promise<void> {
  if (!send) return;
  const { notices, mailbox, isOfAccount } = await withOrganization(db, organizationId, async (tx) => {
    const notices = await unreadAmong(tx, userId, noticeIds);
    const isOfAccount = notices.length > 0 && notices.every((one) => one.is_of_account);
    return { notices, isOfAccount, mailbox: await mailboxOf(tx, userId, isOfAccount) };
  });
  if (notices.length === 0 || !mailbox) return;
  const site = process.env.APP_URL;
  await send({
    to: mailbox.email, subject: `${titleOf(notices)} · ${mailbox.company}`,
    text: [...notices.map(({ title, body }) => [title, body].filter(Boolean).join('\n')), `Ver mis avisos: ${site}/avisos`, ...(isOfAccount ? [] : [`Para dejar de recibir estos correos: ${site}/ajustes/avisos`])].join('\n\n'),
  });
}
