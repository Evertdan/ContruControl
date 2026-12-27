import { getAuthContext } from '@/core/access/application/get-auth-context';
import { getInbox } from '@/core/notifications/application/inbox';
import { observed } from '@/lib/server/observed';
import { currentIdentity } from '@/lib/server/session';

const headers = { 'cache-control': 'no-store' };

export const GET = observed('/api/notifications', async (request) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await getInbox(person, new URL(request.url).searchParams), { headers });
});
