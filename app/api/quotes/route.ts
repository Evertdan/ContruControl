import { getAuthContext } from '@/core/access/application/get-auth-context';
import { createQuote, getQuotes } from '@/core/quotes/application/quotes';
import { observed } from '@/lib/server/observed';
import { readJson } from '@/lib/server/read-json';
import { currentIdentity } from '@/lib/server/session';

const headers = { 'cache-control': 'no-store' };

export const GET = observed('/api/quotes', async (request) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await getQuotes(person, new URL(request.url).searchParams), { headers });
});

export const POST = observed('/api/quotes', async (request) => {
  const person = await getAuthContext(await currentIdentity());
  const { record, created } = await createQuote(person, await readJson(request));
  return Response.json(record, { status: created ? 201 : 200, headers });
});
