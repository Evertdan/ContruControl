import { getAuthContext } from '@/core/access/application/get-auth-context';
import { editSimulation, getSimulation, removeSimulation } from '@/core/simulator/application/simulations';
import { observed } from '@/lib/server/observed';
import { readJson } from '@/lib/server/read-json';
import { currentIdentity } from '@/lib/server/session';

type Context = { params: Promise<{ id: string }> };
const headers = { 'cache-control': 'no-store' };

export const GET = observed('/api/simulations/[id]', async (_request, { params }: Context) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await getSimulation(person, (await params).id), { headers });
});

export const PATCH = observed('/api/simulations/[id]', async (request, { params }: Context) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await editSimulation(person, (await params).id, await readJson(request)), { headers });
});

export const DELETE = observed('/api/simulations/[id]', async (request, { params }: Context) => {
  const person = await getAuthContext(await currentIdentity());
  await removeSimulation(person, (await params).id, new URL(request.url).searchParams);
  return new Response(null, { status: 204, headers });
});
