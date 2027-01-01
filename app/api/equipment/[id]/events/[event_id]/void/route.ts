import { getAuthContext } from '@/core/access/application/get-auth-context';
import { voidUse } from '@/core/equipment/application/void-use';
import { observed } from '@/lib/server/observed';
import { readJson } from '@/lib/server/read-json';
import { currentIdentity } from '@/lib/server/session';

type Context = { params: Promise<{ id: string; event_id: string }> };

export const POST = observed('/api/equipment/[id]/events/[event_id]/void', async (request, { params }: Context) => {
  const person = await getAuthContext(await currentIdentity());
  const { id, event_id } = await params;
  return Response.json(await voidUse(person, id, event_id, await readJson(request)), { headers: { 'cache-control': 'no-store' } });
});
