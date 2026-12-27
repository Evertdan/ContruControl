import { answerQuote } from '@/core/quotes/application/decide';
import { observed } from '@/lib/server/observed';
import { addressOf, createLimit } from '@/lib/server/rate-limit';
import { readJson } from '@/lib/server/read-json';

const limit = createLimit(20, 10 * 60_000);

export const POST = observed('/api/public/quotes/[token]/decide', async (request, { params }: { params: Promise<{ token: string }> }) => {
  limit(addressOf(request));
  return Response.json(await answerQuote((await params).token, await readJson(request)), { headers: { 'cache-control': 'no-store' } });
});
