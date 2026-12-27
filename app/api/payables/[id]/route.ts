import { getAuthContext } from '@/core/access/application/get-auth-context';
import { getPayable } from '@/core/finance/application/payables';
import { observed } from '@/lib/server/observed';
import { currentIdentity } from '@/lib/server/session';

export const GET = observed('/api/payables/[id]', async (_request, { params }: { params: Promise<{ id: string }> }) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await getPayable(person, (await params).id), { headers: { 'cache-control': 'no-store' } });
});
