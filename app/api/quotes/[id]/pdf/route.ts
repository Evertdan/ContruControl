import { getAuthContext } from '@/core/access/application/get-auth-context';
import { getQuotePdf } from '@/core/quotes/application/quote-pdf';
import { observed } from '@/lib/server/observed';
import { currentIdentity } from '@/lib/server/session';

/** The address of the file, or 202 while it is being drawn: ask again after the seconds of Retry-After. */
export const GET = observed('/api/quotes/[id]/pdf', async (_request, { params }: { params: Promise<{ id: string }> }) => {
  const url = await getQuotePdf(await getAuthContext(await currentIdentity()), (await params).id);
  const headers = { 'cache-control': 'no-store' };
  return url ? Response.json({ status: 'ready', url }, { headers }) : Response.json({ status: 'pending' }, { status: 202, headers: { ...headers, 'retry-after': '2' } });
});
