import { getAuthContext } from '@/core/access/application/get-auth-context';
import { getTeam, invite } from '@/core/access/application/team';
import { observed } from '@/lib/server/observed';
import { readJson } from '@/lib/server/read-json';
import { currentIdentity } from '@/lib/server/session';

const headers = { 'cache-control': 'no-store' };

export const GET = observed('/api/settings/team', async () => Response.json(await getTeam(await getAuthContext(await currentIdentity())), { headers }));

export const POST = observed('/api/settings/team', async (request) => {
  const { created, ...answer } = await invite(await getAuthContext(await currentIdentity()), await readJson(request));
  return Response.json(answer, { status: created ? 201 : 200, headers });
});
