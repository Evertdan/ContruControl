import { getAuthContext } from '@/core/access/application/get-auth-context';
import { comparePrices } from '@/core/suppliers/application/compare-prices';
import { observed } from '@/lib/server/observed';
import { currentIdentity } from '@/lib/server/session';

export const GET = observed('/api/materials/[id]/prices', async (_request, { params }: { params: Promise<{ id: string }> }) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await comparePrices(person, (await params).id), { headers: { 'cache-control': 'no-store' } });
});
