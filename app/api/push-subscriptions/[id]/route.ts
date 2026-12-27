import { getAuthContext } from '@/core/access/application/get-auth-context';
import { removeDevice } from '@/core/notifications/application/push';
import { observed } from '@/lib/server/observed';
import { currentIdentity } from '@/lib/server/session';

export const DELETE = observed('/api/push-subscriptions/[id]', async (_request, { params }: { params: Promise<{ id: string }> }) => {
  const person = await getAuthContext(await currentIdentity());
  await removeDevice(person, (await params).id);
  return new Response(null, { status: 204 });
});
