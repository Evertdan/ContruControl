import { getAuthContext } from '@/core/access/application/get-auth-context';
import { receiveOrder } from '@/core/orders/application/receive-order';
import { observed } from '@/lib/server/observed';
import { readJson } from '@/lib/server/read-json';
import { currentIdentity } from '@/lib/server/session';

export const POST = observed('/api/purchase-orders/[id]/receptions', async (request, { params }: { params: Promise<{ id: string }> }) => {
  const person = await getAuthContext(await currentIdentity());
  const { record, created } = await receiveOrder(person, (await params).id, await readJson(request));
  return Response.json(record, { status: created ? 201 : 200, headers: { 'cache-control': 'no-store' } });
});
