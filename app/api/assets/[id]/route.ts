import { getAuthContext } from '@/core/access/application/get-auth-context';
import { editAsset, getAsset } from '@/core/inventory/application/assets';
import { observed } from '@/lib/server/observed';
import { readJson } from '@/lib/server/read-json';
import { currentIdentity } from '@/lib/server/session';

type Context = { params: Promise<{ id: string }> };
const headers = { 'cache-control': 'no-store' };

export const GET = observed('/api/assets/[id]', async (_request, { params }: Context) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await getAsset(person, (await params).id), { headers });
});

export const PATCH = observed('/api/assets/[id]', async (request, { params }: Context) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await editAsset(person, (await params).id, await readJson(request)), { headers });
});
