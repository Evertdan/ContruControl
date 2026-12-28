import { getAuthContext } from '@/core/access/application/get-auth-context';
import { editEquipment, getEquipment } from '@/core/equipment/application/equipment';
import { observed } from '@/lib/server/observed';
import { readJson } from '@/lib/server/read-json';
import { currentIdentity } from '@/lib/server/session';

type Context = { params: Promise<{ id: string }> };
const headers = { 'cache-control': 'no-store' };

export const GET = observed('/api/equipment/[id]', async (_request, { params }: Context) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await getEquipment(person, (await params).id), { headers });
});

export const PATCH = observed('/api/equipment/[id]', async (request, { params }: Context) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await editEquipment(person, (await params).id, await readJson(request)), { headers });
});
