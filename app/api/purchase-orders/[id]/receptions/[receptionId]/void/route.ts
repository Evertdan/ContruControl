import { getAuthContext } from '@/core/access/application/get-auth-context';
import { voidDelivery } from '@/core/orders/application/void-delivery';
import { observed } from '@/lib/server/observed';
import { readJson } from '@/lib/server/read-json';
import { currentIdentity } from '@/lib/server/session';

type Context = { params: Promise<{ id: string; receptionId: string }> };

export const POST = observed('/api/purchase-orders/[id]/receptions/[receptionId]/void', async (request, { params }: Context) => {
  const person = await getAuthContext(await currentIdentity());
  const { id, receptionId } = await params;
  return Response.json(await voidDelivery(person, id, receptionId, await readJson(request)), { headers: { 'cache-control': 'no-store' } });
});
