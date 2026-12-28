import { getAuthContext } from '@/core/access/application/get-auth-context';
import { createEquipment, getFleet } from '@/core/equipment/application/equipment';
import { observed } from '@/lib/server/observed';
import { readJson } from '@/lib/server/read-json';
import { currentIdentity } from '@/lib/server/session';

const headers = { 'cache-control': 'no-store' };

export const GET = observed('/api/equipment', async (request) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await getFleet(person, new URL(request.url).searchParams), { headers });
});

export const POST = observed('/api/equipment', async (request) => {
  const person = await getAuthContext(await currentIdentity());
  const { record, created } = await createEquipment(person, await readJson(request));
  return Response.json(record, { status: created ? 201 : 200, headers });
});
