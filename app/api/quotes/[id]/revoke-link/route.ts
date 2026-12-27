import { getAuthContext } from '@/core/access/application/get-auth-context';
import { revokeLink } from '@/core/quotes/application/share';
import { observed } from '@/lib/server/observed';
import { currentIdentity } from '@/lib/server/session';

export const POST = observed('/api/quotes/[id]/revoke-link', async (_request, { params }: { params: Promise<{ id: string }> }) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await revokeLink(person, (await params).id), { headers: { 'cache-control': 'no-store' } });
});
