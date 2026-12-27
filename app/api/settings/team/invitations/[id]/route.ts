import { getAuthContext } from '@/core/access/application/get-auth-context';
import { cancel, resendInvitation } from '@/core/access/application/team';
import { observed } from '@/lib/server/observed';
import { currentIdentity } from '@/lib/server/session';

type Context = { params: Promise<{ id: string }> };
const headers = { 'cache-control': 'no-store' };

export const POST = observed('/api/settings/team/invitations/[id]', async (_request, { params }: Context) =>
  Response.json(await resendInvitation(await getAuthContext(await currentIdentity()), (await params).id), { headers }));

export const DELETE = observed('/api/settings/team/invitations/[id]', async (_request, { params }: Context) => {
  await cancel(await getAuthContext(await currentIdentity()), (await params).id);
  return new Response(null, { status: 204, headers });
});
