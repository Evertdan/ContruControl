import { getAuthContext } from '@/core/access/application/get-auth-context';
import { refreshPlan } from '@/core/billing/application/hire';
import { observed } from '@/lib/server/observed';
import { currentIdentity } from '@/lib/server/session';

/** Nothing of the request is read: the company is the one of the session. */
export const POST = observed('/api/settings/subscription/refresh', async () => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await refreshPlan(person), { headers: { 'cache-control': 'no-store' } });
});
