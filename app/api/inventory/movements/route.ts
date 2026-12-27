import { getAuthContext } from '@/core/access/application/get-auth-context';
import { moveMaterial } from '@/core/inventory/application/move';
import { getMovements } from '@/core/inventory/application/stock';
import { observed } from '@/lib/server/observed';
import { readJson } from '@/lib/server/read-json';
import { currentIdentity } from '@/lib/server/session';

export const GET = observed('/api/inventory/movements', async (request) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await getMovements(person, new URL(request.url).searchParams), { headers: { 'cache-control': 'no-store' } });
});

export const POST = observed('/api/inventory/movements', async (request) => {
  const person = await getAuthContext(await currentIdentity());
  const { record, created } = await moveMaterial(person, await readJson(request));
  return Response.json(record, { status: created ? 201 : 200, headers: { 'cache-control': 'no-store' } });
});
