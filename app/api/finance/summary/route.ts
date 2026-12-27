import { getAuthContext } from '@/core/access/application/get-auth-context';
import { getFinanceSummary } from '@/core/finance/application/finance-summary';
import { observed } from '@/lib/server/observed';
import { currentIdentity } from '@/lib/server/session';

export const GET = observed('/api/finance/summary', async (request) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await getFinanceSummary(person, new URL(request.url).searchParams), { headers: { 'cache-control': 'no-store' } });
});
