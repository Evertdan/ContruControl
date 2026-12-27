import { getAuthContext } from '@/core/access/application/get-auth-context';
import { getPayables } from '@/core/finance/application/payables';
import { observed } from '@/lib/server/observed';
import { currentIdentity } from '@/lib/server/session';

export const GET = observed('/api/payables', async (request) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await getPayables(person, new URL(request.url).searchParams), { headers: { 'cache-control': 'no-store' } });
});
