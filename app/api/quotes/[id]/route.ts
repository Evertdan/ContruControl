import { getAuthContext } from '@/core/access/application/get-auth-context';
import { editQuote, getQuote } from '@/core/quotes/application/quotes';
import { observed } from '@/lib/server/observed';
import { readJson } from '@/lib/server/read-json';
import { currentIdentity } from '@/lib/server/session';

type Context = { params: Promise<{ id: string }> };
const headers = { 'cache-control': 'no-store' };

export const GET = observed('/api/quotes/[id]', async (_request, { params }: Context) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await getQuote(person, (await params).id), { headers });
});

export const PATCH = observed('/api/quotes/[id]', async (request, { params }: Context) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await editQuote(person, (await params).id, await readJson(request)), { headers });
});
