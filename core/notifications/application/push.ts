import { z } from 'zod';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { AppError } from '@/core/shared/errors';
import { database, type Database } from '@/db/client';
import { preferencesOf, unreadAmong } from '@/db/notifications';
import { activeDevice, forgetDevice, saveDevice } from '@/db/push';
import type { Tasks } from '@/db/tasks';
import { withOrganization } from '@/db/tenant';
import { readFields } from '@/lib/server/fields';
import { isPushAddress, pushSender, type PushMessage, type SendPush } from '@/lib/server/push';

const key = (bytes: number) => z.base64url().refine((value) => Buffer.from(value, 'base64url').length === bytes);
/** What `PushSubscription.toJSON()` gives in the browser. */
const subscription = z.object({ endpoint: z.string().max(2000).refine(isPushAddress), keys: z.object({ p256dh: key(65), auth: key(16) }) });

export async function addDevice({ organizationId, userId, sessionId }: AuthContext, input: unknown, db: Database = database()): Promise<{ id: string }> {
  const { endpoint, keys } = readFields(subscription, input, 'No pudimos activar los avisos en este teléfono.');
  return withOrganization(db, organizationId, async (tx) => ({ id: await saveDevice(tx, userId, sessionId, { endpoint, ...keys }) }));
}

/** Removing one that is no longer there is not an error: whoever closes the session wants it out. */
export async function removeDevice({ organizationId, userId }: AuthContext, id: string, db: Database = database()): Promise<void> {
  if (!z.uuid().safeParse(id).success) throw new AppError('NOT_FOUND', 'No encontramos este teléfono.');
  await withOrganization(db, organizationId, (tx) => forgetDevice(tx, userId, id));
}

export const titleOf = (notices: { title: string }[]): string => (notices.length === 1 ? notices[0]!.title : `${notices.length} avisos nuevos`);
/** Several at once are a single sound. */
function messageOf(notices: { id: string; title: string; body: string | null }[]): PushMessage {
  const [{ id, title, body }] = notices as [(typeof notices)[number]];
  return notices.length === 1 ? { id, title, body: body ?? '' } : { id, title: titleOf(notices), body: [...new Set(notices.map((one) => one.title))].slice(0, 3).join(' · ') };
}

/** Sends to one phone what is still unread. Each phone has its own task, so one that fails never repeats a notice in the others. */
export async function sendPush({ organizationId, userId, deviceId, noticeIds }: Tasks['notification.push'], db: Database = database(), send: SendPush | undefined = pushSender()): Promise<void> {
  if (!send) return;
  const { notices, device } = await withOrganization(db, organizationId, async (tx) => ({
    notices: await unreadAmong(tx, userId, noticeIds), device: (await preferencesOf(tx, userId)).push ? await activeDevice(tx, userId, deviceId) : undefined,
  }));
  if (notices.length === 0 || !device) return;
  if ((await send(device, messageOf(notices))) === 'gone') await withOrganization(db, organizationId, (tx) => forgetDevice(tx, userId, deviceId));
}
