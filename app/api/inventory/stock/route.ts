import { getAuthContext } from '@/core/access/application/get-auth-context';
import { getStock } from '@/core/inventory/application/stock';
import { observed } from '@/lib/server/observed';
import { currentIdentity } from '@/lib/server/session';

export const GET = observed('/api/inventory/stock', async (request) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await getStock(person, new URL(request.url).searchParams), { headers: { 'cache-control': 'no-store' } });
});
