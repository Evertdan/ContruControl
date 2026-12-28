import { getAuthContext } from '@/core/access/application/get-auth-context';
import { revoke } from '@/core/access/application/revoke-member';
import { observed } from '@/lib/server/observed';
import { readJson } from '@/lib/server/read-json';
import { currentIdentity } from '@/lib/server/session';

export const POST = observed('/api/settings/team/members/[id]/revoke', async (request, { params }: { params: Promise<{ id: string }> }) => {
  await revoke(await getAuthContext(await currentIdentity()), (await params).id, await readJson(request));
  return new Response(null, { status: 204 });
});
