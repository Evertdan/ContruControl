import { getAuthContext } from '@/core/access/application/get-auth-context';
import { cancelPlan, keepPlan } from '@/core/billing/application/hire';
import { observed } from '@/lib/server/observed';
import { formBytes, readJson } from '@/lib/server/read-json';
import { currentIdentity } from '@/lib/server/session';

const headers = { 'cache-control': 'no-store' };
export const POST = observed('/api/settings/subscription/cancel', async (request) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await cancelPlan(person, await readJson(request, formBytes)), { headers });
});
export const DELETE = observed('/api/settings/subscription/cancel', async () => Response.json(await keepPlan(await getAuthContext(await currentIdentity())), { headers }));
