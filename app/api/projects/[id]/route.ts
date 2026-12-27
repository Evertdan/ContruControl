import { getAuthContext } from '@/core/access/application/get-auth-context';
import { getProject } from '@/core/projects/application/projects';
import { observed } from '@/lib/server/observed';
import { currentIdentity } from '@/lib/server/session';

type Context = { params: Promise<{ id: string }> };
const headers = { 'cache-control': 'no-store' };

export const GET = observed('/api/projects/[id]', async (_request, { params }: Context) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await getProject(person, (await params).id), { headers });
});
