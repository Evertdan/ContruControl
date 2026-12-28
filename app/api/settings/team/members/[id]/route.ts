import { getAuthContext } from '@/core/access/application/get-auth-context';
import { editMember } from '@/core/access/application/team-member';
import { observed } from '@/lib/server/observed';
import { readJson } from '@/lib/server/read-json';
import { currentIdentity } from '@/lib/server/session';

export const PATCH = observed('/api/settings/team/members/[id]', async (request, { params }: { params: Promise<{ id: string }> }) =>
  Response.json(await editMember(await getAuthContext(await currentIdentity()), (await params).id, await readJson(request)), { headers: { 'cache-control': 'no-store' } }));
