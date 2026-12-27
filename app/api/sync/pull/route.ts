import { getAuthContext } from '@/core/access/application/get-auth-context';
import { pull } from '@/core/sync/application/pull';
import { observed } from '@/lib/server/observed';
import { currentIdentity } from '@/lib/server/session';

export const GET = observed('/api/sync/pull', async (request) => {
  const query = new URL(request.url).searchParams;
  const person = await getAuthContext(await currentIdentity(), undefined, { user_id: query.get('user_id'), organization_id: query.get('organization_id') });
  return Response.json(await pull(person, query), { headers: { 'cache-control': 'no-store' } });
});
