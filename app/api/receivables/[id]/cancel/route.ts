import { getAuthContext } from '@/core/access/application/get-auth-context';
import { cancelReceivable } from '@/core/finance/application/cancel-receivable';
import { observed } from '@/lib/server/observed';
import { readJson } from '@/lib/server/read-json';
import { currentIdentity } from '@/lib/server/session';

type Context = { params: Promise<{ id: string }> };

export const POST = observed('/api/receivables/[id]/cancel', async (request, { params }: Context) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await cancelReceivable(person, (await params).id, await readJson(request)), { headers: { 'cache-control': 'no-store' } });
});
