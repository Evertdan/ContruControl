import { getAuthContext } from '@/core/access/application/get-auth-context';
import { cancelQuote } from '@/core/quotes/application/cancel';
import { observed } from '@/lib/server/observed';
import { readJson } from '@/lib/server/read-json';
import { currentIdentity } from '@/lib/server/session';

export const POST = observed('/api/quotes/[id]/cancel', async (request, { params }: { params: Promise<{ id: string }> }) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await cancelQuote(person, (await params).id, await readJson(request)), { headers: { 'cache-control': 'no-store' } });
});
