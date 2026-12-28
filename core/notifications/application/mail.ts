import { database, type Database } from '@/db/client';
import { mailboxOf, unreadAmong } from '@/db/notifications';
import type { Tasks } from '@/db/tasks';
import { withOrganization } from '@/db/tenant';
import { sendMail } from '@/lib/server/mail';
import { titleOf } from './push';

/** Writes what is still unread, all in one email. The preference is read again: they may have turned it off meanwhile. */
export async function sendNoticeMail({ organizationId, userId, noticeIds }: Tasks['notification.mail'], db: Database = database(), send: typeof sendMail | undefined = process.env.SMTP_URL ? sendMail : undefined): Promise<void> {
  if (!send) return;
  const { notices, mailbox } = await withOrganization(db, organizationId, async (tx) => ({ notices: await unreadAmong(tx, userId, noticeIds), mailbox: await mailboxOf(tx, userId) }));
  if (notices.length === 0 || !mailbox) return;
  const site = process.env.APP_URL;
  await send({
    to: mailbox.email, subject: `${titleOf(notices)} · ${mailbox.company}`,
    text: [...notices.map(({ title, body }) => [title, body].filter(Boolean).join('\n')), `Ver mis avisos: ${site}/avisos`, `Para dejar de recibir estos correos: ${site}/ajustes/avisos`].join('\n\n'),
  });
}
