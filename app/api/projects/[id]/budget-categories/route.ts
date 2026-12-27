import { getAuthContext } from '@/core/access/application/get-auth-context';
import { createCategory, getCategories } from '@/core/projects/application/budget';
import { observed } from '@/lib/server/observed';
import { readJson } from '@/lib/server/read-json';
import { currentIdentity } from '@/lib/server/session';

type Context = { params: Promise<{ id: string }> };
const headers = { 'cache-control': 'no-store' };

export const GET = observed('/api/projects/[id]/budget-categories', async (_request, { params }: Context) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await getCategories(person, (await params).id), { headers });
});

export const POST = observed('/api/projects/[id]/budget-categories', async (request, { params }: Context) => {
  const person = await getAuthContext(await currentIdentity());
  const { record, created } = await createCategory(person, (await params).id, await readJson(request));
  return Response.json(record, { status: created ? 201 : 200, headers });
});
