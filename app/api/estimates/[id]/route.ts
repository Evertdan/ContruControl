import { getAuthContext } from '@/core/access/application/get-auth-context';
import { getEstimate } from '@/core/estimates/application/estimates';
import { observed } from '@/lib/server/observed';
import { currentIdentity } from '@/lib/server/session';

type Context = { params: Promise<{ id: string }> };

export const GET = observed('/api/estimates/[id]', async (_request, { params }: Context) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await getEstimate(person, (await params).id), { headers: { 'cache-control': 'no-store' } });
});
