import { getAuthContext } from '@/core/access/application/get-auth-context';
import { hirePlan } from '@/core/billing/application/hire';
import { observed } from '@/lib/server/observed';
import { addressOf } from '@/lib/server/rate-limit';
import { formBytes, readJson } from '@/lib/server/read-json';
import { currentIdentity } from '@/lib/server/session';

export const POST = observed('/api/settings/subscription/checkout', async (request) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await hirePlan(person, await readJson(request, formBytes), addressOf(request)), { headers: { 'cache-control': 'no-store' } });
});
