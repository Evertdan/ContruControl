import { getAuthContext } from '@/core/access/application/get-auth-context';
import { createItem, getItems } from '@/core/projects/application/budget';
import { observed } from '@/lib/server/observed';
import { readJson } from '@/lib/server/read-json';
import { currentIdentity } from '@/lib/server/session';

type Context = { params: Promise<{ id: string }> };
const headers = { 'cache-control': 'no-store' };

export const GET = observed('/api/projects/[id]/budget-items', async (request, { params }: Context) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await getItems(person, (await params).id, new URL(request.url).searchParams), { headers });
});

export const POST = observed('/api/projects/[id]/budget-items', async (request, { params }: Context) => {
  const person = await getAuthContext(await currentIdentity());
  const { record, created } = await createItem(person, (await params).id, await readJson(request));
  return Response.json(record, { status: created ? 201 : 200, headers });
});
