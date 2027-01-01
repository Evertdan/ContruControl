import { getAuthContext } from '@/core/access/application/get-auth-context';
import { addDevice } from '@/core/notifications/application/push';
import { deviceCookie } from '@/lib/server/device-cookie';
import { observed } from '@/lib/server/observed';
import { readJson } from '@/lib/server/read-json';
import { currentIdentity } from '@/lib/server/session';

export const POST = observed('/api/push-subscriptions', async (request) => {
  const person = await getAuthContext(await currentIdentity());
  const device = await addDevice(person, await readJson(request));
  return Response.json(device, { status: 201, headers: { 'cache-control': 'no-store', 'set-cookie': deviceCookie(device.id) } });
});
