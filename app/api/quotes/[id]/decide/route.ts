import { getAuthContext } from '@/core/access/application/get-auth-context';
import { decideQuote } from '@/core/quotes/application/decide';
import { observed } from '@/lib/server/observed';
import { readJson } from '@/lib/server/read-json';
import { currentIdentity } from '@/lib/server/session';

export const POST = observed('/api/quotes/[id]/decide', async (request, { params }: { params: Promise<{ id: string }> }) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await decideQuote(person, (await params).id, await readJson(request)), { headers: { 'cache-control': 'no-store' } });
});
