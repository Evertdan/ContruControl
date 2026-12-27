import { getAuthContext } from '@/core/access/application/get-auth-context';
import { editClient, getClient } from '@/core/clients/application/clients';
import { observed } from '@/lib/server/observed';
import { readJson } from '@/lib/server/read-json';
import { currentIdentity } from '@/lib/server/session';

type Context = { params: Promise<{ id: string }> };
const headers = { 'cache-control': 'no-store' };

export const GET = observed('/api/clients/[id]', async (_request, { params }: Context) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await getClient(person, (await params).id), { headers });
});

export const PATCH = observed('/api/clients/[id]', async (request, { params }: Context) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await editClient(person, (await params).id, await readJson(request)), { headers });
});
