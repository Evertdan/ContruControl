import { getAuthContext } from '@/core/access/application/get-auth-context';
import { editCategory, removeLine } from '@/core/projects/application/budget';
import { observed } from '@/lib/server/observed';
import { readJson } from '@/lib/server/read-json';
import { currentIdentity } from '@/lib/server/session';

type Context = { params: Promise<{ id: string; lineId: string }> };
const headers = { 'cache-control': 'no-store' };

export const PATCH = observed('/api/projects/[id]/budget-categories/[lineId]', async (request, { params }: Context) => {
  const person = await getAuthContext(await currentIdentity());
  const { id, lineId } = await params;
  return Response.json(await editCategory(person, id, lineId, await readJson(request)), { headers });
});

export const DELETE = observed('/api/projects/[id]/budget-categories/[lineId]', async (request, { params }: Context) => {
  const person = await getAuthContext(await currentIdentity());
  const { id, lineId } = await params;
  await removeLine(person, id, 'category', lineId, new URL(request.url).searchParams.get('version'));
  return new Response(null, { status: 204, headers });
});
