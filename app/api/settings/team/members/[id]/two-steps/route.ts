import { getAuthContext } from '@/core/access/application/get-auth-context';
import { removeTwoSteps } from '@/core/access/application/remove-two-steps';
import { observed } from '@/lib/server/observed';
import { readJson } from '@/lib/server/read-json';
import { currentIdentity } from '@/lib/server/session';

export const DELETE = observed('/api/settings/team/members/[id]/two-steps', async (request, { params }: { params: Promise<{ id: string }> }) => {
  await removeTwoSteps(await getAuthContext(await currentIdentity()), (await params).id, await readJson(request), request.headers);
  return new Response(null, { status: 204 });
});
