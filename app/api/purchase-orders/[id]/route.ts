import { getAuthContext } from '@/core/access/application/get-auth-context';
import { editOrder } from '@/core/orders/application/orders';
import { getOrderWithReceptions } from '@/core/orders/application/receive-order';
import { observed } from '@/lib/server/observed';
import { readJson } from '@/lib/server/read-json';
import { currentIdentity } from '@/lib/server/session';

type Context = { params: Promise<{ id: string }> };
const headers = { 'cache-control': 'no-store' };

export const GET = observed('/api/purchase-orders/[id]', async (_request, { params }: Context) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await getOrderWithReceptions(person, (await params).id), { headers });
});

export const PATCH = observed('/api/purchase-orders/[id]', async (request, { params }: Context) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await editOrder(person, (await params).id, await readJson(request)), { headers });
});
