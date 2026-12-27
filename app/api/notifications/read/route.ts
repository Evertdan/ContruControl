import { getAuthContext } from '@/core/access/application/get-auth-context';
import { readAllNotices } from '@/core/notifications/application/inbox';
import { observed } from '@/lib/server/observed';
import { readJson } from '@/lib/server/read-json';
import { currentIdentity } from '@/lib/server/session';

const headers = { 'cache-control': 'no-store' };

export const POST = observed('/api/notifications/read', async (request) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await readAllNotices(person, await readJson(request)), { headers });
});
