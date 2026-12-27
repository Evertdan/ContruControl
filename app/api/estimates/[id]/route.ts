import { getAuthContext } from '@/core/access/application/get-auth-context';
import { editEstimate, getEstimate } from '@/core/estimates/application/estimates';
import { observed } from '@/lib/server/observed';
import { readJson } from '@/lib/server/read-json';
import { currentIdentity } from '@/lib/server/session';

type Context = { params: Promise<{ id: string }> };

export const GET = observed('/api/estimates/[id]', async (_request, { params }: Context) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await getEstimate(person, (await params).id), { headers: { 'cache-control': 'no-store' } });
});

export const PATCH = observed('/api/estimates/[id]', async (request, { params }: Context) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await editEstimate(person, (await params).id, await readJson(request)), { headers: { 'cache-control': 'no-store' } });
});
