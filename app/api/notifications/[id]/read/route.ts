import { getAuthContext } from '@/core/access/application/get-auth-context';
import { readNotice } from '@/core/notifications/application/inbox';
import { observed } from '@/lib/server/observed';
import { currentIdentity } from '@/lib/server/session';

const headers = { 'cache-control': 'no-store' };

export const POST = observed('/api/notifications/[id]/read', async (_request, { params }: { params: Promise<{ id: string }> }) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await readNotice(person, (await params).id), { headers });
});
