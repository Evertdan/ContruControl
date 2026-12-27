import { getAuthContext } from '@/core/access/application/get-auth-context';
import { push } from '@/core/sync/application/push';
import { observed } from '@/lib/server/observed';
import { readJson } from '@/lib/server/read-json';
import { currentIdentity } from '@/lib/server/session';

export const POST = observed('/api/sync/push', async (request) => {
  const identity = await currentIdentity();
  const body = identity && (await readJson(request));
  // Without an account it is not a request of the app, and the use case says so.
  const account = body && typeof body === 'object' && 'user_id' in body && 'organization_id' in body ? body : undefined;
  const person = await getAuthContext(identity, undefined, account);
  return Response.json(await push(person, body), { headers: { 'cache-control': 'no-store' } });
});
