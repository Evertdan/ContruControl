import { getAuthContext } from '@/core/access/application/get-auth-context';
import { searchAll } from '@/core/search/application/search';
import { observed } from '@/lib/server/observed';
import { limitExpensive } from '@/lib/server/rate-limit';
import { currentIdentity } from '@/lib/server/session';

export const GET = observed('/api/search', async (request) => {
  const person = await getAuthContext(await currentIdentity());
  limitExpensive('search', person);
  return Response.json(await searchAll(person, new URL(request.url).searchParams), { headers: { 'cache-control': 'no-store' } });
});
