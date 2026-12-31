import { getAuthContext } from '@/core/access/application/get-auth-context';
import { editWorkWeek, getWorkWeek } from '@/core/settings/application/work-week';
import { observed } from '@/lib/server/observed';
import { readJson } from '@/lib/server/read-json';
import { currentIdentity } from '@/lib/server/session';

const headers = { 'cache-control': 'no-store' };

export const GET = observed('/api/settings/work-week', async () => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await getWorkWeek(person), { headers });
});

export const PATCH = observed('/api/settings/work-week', async (request) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await editWorkWeek(person, await readJson(request)), { headers });
});
