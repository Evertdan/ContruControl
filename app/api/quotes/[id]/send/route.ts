import { getAuthContext } from '@/core/access/application/get-auth-context';
import { sendQuote } from '@/core/quotes/application/send';
import { observed } from '@/lib/server/observed';
import { currentIdentity } from '@/lib/server/session';

export const POST = observed('/api/quotes/[id]/send', async (_request, { params }: { params: Promise<{ id: string }> }) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await sendQuote(person, (await params).id), { headers: { 'cache-control': 'no-store' } });
});
