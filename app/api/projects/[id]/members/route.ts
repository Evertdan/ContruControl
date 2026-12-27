import { getAuthContext } from '@/core/access/application/get-auth-context';
import { getMembers, setMembers } from '@/core/projects/application/project-members';
import { observed } from '@/lib/server/observed';
import { readJson } from '@/lib/server/read-json';
import { currentIdentity } from '@/lib/server/session';

type Context = { params: Promise<{ id: string }> };
const headers = { 'cache-control': 'no-store' };

export const GET = observed('/api/projects/[id]/members', async (_request, { params }: Context) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await getMembers(person, (await params).id), { headers });
});

export const PUT = observed('/api/projects/[id]/members', async (request, { params }: Context) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await setMembers(person, (await params).id, await readJson(request)), { headers });
});
