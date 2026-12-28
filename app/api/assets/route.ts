import { getAuthContext } from '@/core/access/application/get-auth-context';
import { createAsset, getAssets } from '@/core/inventory/application/assets';
import { observed } from '@/lib/server/observed';
import { readJson } from '@/lib/server/read-json';
import { currentIdentity } from '@/lib/server/session';

const headers = { 'cache-control': 'no-store' };

export const GET = observed('/api/assets', async (request) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await getAssets(person, new URL(request.url).searchParams), { headers });
});

export const POST = observed('/api/assets', async (request) => {
  const person = await getAuthContext(await currentIdentity());
  const { record, created } = await createAsset(person, await readJson(request));
  return Response.json(record, { status: created ? 201 : 200, headers });
});
