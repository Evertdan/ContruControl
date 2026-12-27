import { getAuthContext } from '@/core/access/application/get-auth-context';
import { cancelMovement } from '@/core/finance/application/cancel-movement';
import { observed } from '@/lib/server/observed';
import { readJson } from '@/lib/server/read-json';
import { currentIdentity } from '@/lib/server/session';

type Context = { params: Promise<{ id: string }> };

export const POST = observed('/api/transactions/[id]/cancel', async (request, { params }: Context) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await cancelMovement(person, (await params).id, await readJson(request)), { headers: { 'cache-control': 'no-store' } });
});
