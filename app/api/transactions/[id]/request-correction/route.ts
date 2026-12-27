import { getAuthContext } from '@/core/access/application/get-auth-context';
import { requestCorrection } from '@/core/finance/application/request-correction';
import { observed } from '@/lib/server/observed';
import { readJson } from '@/lib/server/read-json';
import { currentIdentity } from '@/lib/server/session';

type Context = { params: Promise<{ id: string }> };

export const POST = observed('/api/transactions/[id]/request-correction', async (request, { params }: Context) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await requestCorrection(person, (await params).id, await readJson(request)), { headers: { 'cache-control': 'no-store' } });
});
