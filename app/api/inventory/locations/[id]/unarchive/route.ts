import { getAuthContext } from '@/core/access/application/get-auth-context';
import { archiveWarehouse } from '@/core/inventory/application/places';
import { observed } from '@/lib/server/observed';
import { currentIdentity } from '@/lib/server/session';

export const POST = observed('/api/inventory/locations/[id]/unarchive', async (_request, { params }: { params: Promise<{ id: string }> }) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await archiveWarehouse(person, (await params).id, false), { headers: { 'cache-control': 'no-store' } });
});
