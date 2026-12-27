import { getAuthContext } from '@/core/access/application/get-auth-context';
import { getSubscription } from '@/core/billing/application/subscription';
import { observed } from '@/lib/server/observed';
import { currentIdentity } from '@/lib/server/session';

export const GET = observed('/api/settings/subscription', async () => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await getSubscription(person), { headers: { 'cache-control': 'no-store' } });
});
