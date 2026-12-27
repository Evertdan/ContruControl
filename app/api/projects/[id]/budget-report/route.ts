import { getAuthContext } from '@/core/access/application/get-auth-context';
import { getBudgetReport } from '@/core/finance/application/budget-report';
import { observed } from '@/lib/server/observed';
import { currentIdentity } from '@/lib/server/session';

export const GET = observed('/api/projects/[id]/budget-report', async (request, { params }: { params: Promise<{ id: string }> }) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await getBudgetReport(person, (await params).id, new URL(request.url).searchParams), { headers: { 'cache-control': 'no-store' } });
});
