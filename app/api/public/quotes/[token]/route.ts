import { getPublicQuote } from '@/core/quotes/application/public-quote';
import { observed } from '@/lib/server/observed';
import { addressOf, createLimit } from '@/lib/server/rate-limit';

const limit = createLimit(60, 10 * 60_000);

export const GET = observed('/api/public/quotes/[token]', async (request, { params }: { params: Promise<{ token: string }> }) => {
  limit(addressOf(request));
  return Response.json(await getPublicQuote((await params).token), { headers: { 'cache-control': 'no-store' } });
});
