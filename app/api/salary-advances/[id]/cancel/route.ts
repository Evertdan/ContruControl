import { getAuthContext } from '@/core/access/application/get-auth-context';
import { cancelAdvance } from '@/core/people/application/advances';
import { observed } from '@/lib/server/observed';
import { readJson } from '@/lib/server/read-json';
import { currentIdentity } from '@/lib/server/session';

type Context = { params: Promise<{ id: string }> };

export const POST = observed('/api/salary-advances/[id]/cancel', async (request, { params }: Context) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await cancelAdvance(person, (await params).id, await readJson(request)), { headers: { 'cache-control': 'no-store' } });
});
