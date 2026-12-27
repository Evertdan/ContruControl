import { getAuthContext } from '@/core/access/application/get-auth-context';
import { getFlowReport } from '@/core/finance/application/reports';
import { observed } from '@/lib/server/observed';
import { currentIdentity } from '@/lib/server/session';

export const GET = observed('/api/reports/flow', async (request) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await getFlowReport(person, new URL(request.url).searchParams), { headers: { 'cache-control': 'no-store' } });
});
