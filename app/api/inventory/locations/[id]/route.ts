import { getAuthContext } from '@/core/access/application/get-auth-context';
import { editWarehouse, getPlace } from '@/core/inventory/application/places';
import { observed } from '@/lib/server/observed';
import { readJson } from '@/lib/server/read-json';
import { currentIdentity } from '@/lib/server/session';

type Context = { params: Promise<{ id: string }> };
const headers = { 'cache-control': 'no-store' };

export const GET = observed('/api/inventory/locations/[id]', async (_request, { params }: Context) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await getPlace(person, (await params).id), { headers });
});

export const PATCH = observed('/api/inventory/locations/[id]', async (request, { params }: Context) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await editWarehouse(person, (await params).id, await readJson(request)), { headers });
});
