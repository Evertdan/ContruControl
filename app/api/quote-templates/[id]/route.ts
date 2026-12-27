import { getAuthContext } from '@/core/access/application/get-auth-context';
import { editTemplate, getTemplate } from '@/core/templates/application/templates';
import { observed } from '@/lib/server/observed';
import { readJson } from '@/lib/server/read-json';
import { currentIdentity } from '@/lib/server/session';

type Context = { params: Promise<{ id: string }> };
const headers = { 'cache-control': 'no-store' };

export const GET = observed('/api/quote-templates/[id]', async (_request, { params }: Context) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await getTemplate(person, (await params).id), { headers });
});

export const PATCH = observed('/api/quote-templates/[id]', async (request, { params }: Context) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await editTemplate(person, (await params).id, await readJson(request)), { headers });
});
