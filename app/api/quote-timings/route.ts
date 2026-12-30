import { getAuthContext } from '@/core/access/application/get-auth-context';
import { recordTiming } from '@/core/quotes/application/timing';
import { observed } from '@/lib/server/observed';
import { readJson } from '@/lib/server/read-json';
import { currentIdentity } from '@/lib/server/session';

export const POST = observed('/api/quote-timings', async (request) => {
  const person = await getAuthContext(await currentIdentity());
  recordTiming(person, await readJson(request));
  return new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } });
});
