import { getAuthContext } from '@/core/access/application/get-auth-context';
import { getMovements } from '@/core/inventory/application/stock';
import { observed } from '@/lib/server/observed';
import { currentIdentity } from '@/lib/server/session';

export const GET = observed('/api/inventory/movements', async (request) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await getMovements(person, new URL(request.url).searchParams), { headers: { 'cache-control': 'no-store' } });
});
