import { getAuthContext } from '@/core/access/application/get-auth-context';
import { getActivity } from '@/core/activity/application/get-activity';
import { observed } from '@/lib/server/observed';
import { currentIdentity } from '@/lib/server/session';

export const GET = observed('/api/audit', async (request) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await getActivity(person, new URL(request.url).searchParams), { headers: { 'cache-control': 'no-store' } });
});
