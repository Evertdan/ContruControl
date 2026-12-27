import { getAuthContext } from '@/core/access/application/get-auth-context';
import { getCrew, setCrew } from '@/core/people/application/crew';
import { observed } from '@/lib/server/observed';
import { readJson } from '@/lib/server/read-json';
import { currentIdentity } from '@/lib/server/session';

type Context = { params: Promise<{ id: string }> };
const headers = { 'cache-control': 'no-store' };

export const GET = observed('/api/projects/[id]/employees', async (_request, { params }: Context) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await getCrew(person, (await params).id), { headers });
});

export const PUT = observed('/api/projects/[id]/employees', async (request, { params }: Context) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await setCrew(person, (await params).id, await readJson(request)), { headers });
});
