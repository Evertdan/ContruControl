import { getAuthContext } from '@/core/access/application/get-auth-context';
import { archiveEquipment } from '@/core/equipment/application/equipment';
import { observed } from '@/lib/server/observed';
import { currentIdentity } from '@/lib/server/session';

export const POST = observed('/api/equipment/[id]/unarchive', async (_request, { params }: { params: Promise<{ id: string }> }) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await archiveEquipment(person, (await params).id, false), { headers: { 'cache-control': 'no-store' } });
});
