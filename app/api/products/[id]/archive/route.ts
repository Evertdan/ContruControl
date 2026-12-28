import { getAuthContext } from '@/core/access/application/get-auth-context';
import { archiveProduct } from '@/core/suppliers/application/products';
import { observed } from '@/lib/server/observed';
import { currentIdentity } from '@/lib/server/session';

export const POST = observed('/api/products/[id]/archive', async (_request, { params }: { params: Promise<{ id: string }> }) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await archiveProduct(person, (await params).id, true), { headers: { 'cache-control': 'no-store' } });
});
