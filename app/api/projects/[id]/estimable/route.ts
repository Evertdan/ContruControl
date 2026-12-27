import { getAuthContext } from '@/core/access/application/get-auth-context';
import { getEstimable } from '@/core/estimates/application/estimates';
import { observed } from '@/lib/server/observed';
import { currentIdentity } from '@/lib/server/session';

type Context = { params: Promise<{ id: string }> };

export const GET = observed('/api/projects/[id]/estimable', async (request, { params }: Context) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await getEstimable(person, (await params).id, new URL(request.url).searchParams), { headers: { 'cache-control': 'no-store' } });
});
