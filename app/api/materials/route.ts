import { getAuthContext } from '@/core/access/application/get-auth-context';
import { createMaterial, getMaterials } from '@/core/inventory/application/materials';
import { observed } from '@/lib/server/observed';
import { readJson } from '@/lib/server/read-json';
import { currentIdentity } from '@/lib/server/session';

const headers = { 'cache-control': 'no-store' };

export const GET = observed('/api/materials', async (request) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await getMaterials(person, new URL(request.url).searchParams), { headers });
});

export const POST = observed('/api/materials', async (request) => {
  const person = await getAuthContext(await currentIdentity());
  const { record, created } = await createMaterial(person, await readJson(request));
  return Response.json(record, { status: created ? 201 : 200, headers });
});
