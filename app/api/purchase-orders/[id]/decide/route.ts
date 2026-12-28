import { getAuthContext } from '@/core/access/application/get-auth-context';
import { decideOrder } from '@/core/orders/application/approve-order';
import { observed } from '@/lib/server/observed';
import { readJson } from '@/lib/server/read-json';
import { currentIdentity } from '@/lib/server/session';

export const POST = observed('/api/purchase-orders/[id]/decide', async (request, { params }: { params: Promise<{ id: string }> }) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await decideOrder(person, (await params).id, await readJson(request)), { headers: { 'cache-control': 'no-store' } });
});
