import { getAuthContext } from '@/core/access/application/get-auth-context';
import { addDevice } from '@/core/notifications/application/push';
import { observed } from '@/lib/server/observed';
import { readJson } from '@/lib/server/read-json';
import { currentIdentity } from '@/lib/server/session';

export const POST = observed('/api/push-subscriptions', async (request) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await addDevice(person, await readJson(request)), { status: 201, headers: { 'cache-control': 'no-store' } });
});
