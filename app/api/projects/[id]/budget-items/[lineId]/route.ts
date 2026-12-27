import { getAuthContext } from '@/core/access/application/get-auth-context';
import { editItem } from '@/core/projects/application/budget';
import { observed } from '@/lib/server/observed';
import { readJson } from '@/lib/server/read-json';
import { currentIdentity } from '@/lib/server/session';

type Context = { params: Promise<{ id: string; lineId: string }> };
const headers = { 'cache-control': 'no-store' };

export const PATCH = observed('/api/projects/[id]/budget-items/[lineId]', async (request, { params }: Context) => {
  const person = await getAuthContext(await currentIdentity());
  const { id, lineId } = await params;
  return Response.json(await editItem(person, id, lineId, await readJson(request)), { headers });
});
