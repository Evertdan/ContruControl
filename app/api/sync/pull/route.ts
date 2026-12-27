import { getAuthContext } from '@/core/access/application/get-auth-context';
import { pull } from '@/core/sync/application/pull';
import { observed } from '@/lib/server/observed';
import { currentIdentity } from '@/lib/server/session';

export const GET = observed('/api/sync/pull', async (request) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await pull(person, new URL(request.url).searchParams), { headers: { 'cache-control': 'no-store' } });
});
