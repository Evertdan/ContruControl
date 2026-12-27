import { getAuthContext } from '@/core/access/application/get-auth-context';
import { getProjectSummary } from '@/core/finance/application/project-summary';
import { observed } from '@/lib/server/observed';
import { currentIdentity } from '@/lib/server/session';

export const GET = observed('/api/projects/[id]/summary', async (_request, { params }: { params: Promise<{ id: string }> }) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await getProjectSummary(person, (await params).id), { headers: { 'cache-control': 'no-store' } });
});
