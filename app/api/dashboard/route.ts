import { getAuthContext } from '@/core/access/application/get-auth-context';
import { getDashboard } from '@/core/dashboard/application/get-dashboard';
import { observed } from '@/lib/server/observed';
import { currentIdentity } from '@/lib/server/session';

export const GET = observed('/api/dashboard', async (request) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await getDashboard(person, new URL(request.url).searchParams), { headers: { 'cache-control': 'no-store' } });
});
