import { getAuthContext } from '@/core/access/application/get-auth-context';
import { getAdvance } from '@/core/people/application/advances';
import { observed } from '@/lib/server/observed';
import { currentIdentity } from '@/lib/server/session';

export const GET = observed('/api/salary-advances/[id]', async (_request, { params }: { params: Promise<{ id: string }> }) =>
  Response.json(await getAdvance(await getAuthContext(await currentIdentity()), (await params).id), { headers: { 'cache-control': 'no-store' } }));
