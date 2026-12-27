import { getAuthContext } from '@/core/access/application/get-auth-context';
import { archiveClient } from '@/core/clients/application/clients';
import { observed } from '@/lib/server/observed';
import { currentIdentity } from '@/lib/server/session';

export const POST = observed('/api/clients/[id]/unarchive', async (_request, { params }: { params: Promise<{ id: string }> }) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await archiveClient(person, (await params).id, false), { headers: { 'cache-control': 'no-store' } });
});
