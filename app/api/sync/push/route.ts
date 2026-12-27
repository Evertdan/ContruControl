import { getAuthContext } from '@/core/access/application/get-auth-context';
import { push } from '@/core/sync/application/push';
import { observed } from '@/lib/server/observed';
import { readJson } from '@/lib/server/read-json';
import { currentIdentity } from '@/lib/server/session';

export const POST = observed('/api/sync/push', async (request) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await push(person, await readJson(request)), { headers: { 'cache-control': 'no-store' } });
});
