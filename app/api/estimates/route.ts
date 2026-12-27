import { getAuthContext } from '@/core/access/application/get-auth-context';
import { createEstimate, getEstimates } from '@/core/estimates/application/estimates';
import { observed } from '@/lib/server/observed';
import { readJson } from '@/lib/server/read-json';
import { currentIdentity } from '@/lib/server/session';

export const POST = observed('/api/estimates', async (request) => {
  const person = await getAuthContext(await currentIdentity());
  const { record, created } = await createEstimate(person, await readJson(request));
  return Response.json(record, { status: created ? 201 : 200, headers: { 'cache-control': 'no-store' } });
});

export const GET = observed('/api/estimates', async (request) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await getEstimates(person, new URL(request.url).searchParams), { headers: { 'cache-control': 'no-store' } });
});
