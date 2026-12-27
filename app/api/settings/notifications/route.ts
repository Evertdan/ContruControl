import { getAuthContext } from '@/core/access/application/get-auth-context';
import { editPreferences, getPreferences } from '@/core/notifications/application/inbox';
import { observed } from '@/lib/server/observed';
import { readJson } from '@/lib/server/read-json';
import { currentIdentity } from '@/lib/server/session';

const headers = { 'cache-control': 'no-store' };

export const GET = observed('/api/settings/notifications', async () => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await getPreferences(person), { headers });
});

export const PATCH = observed('/api/settings/notifications', async (request) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await editPreferences(person, await readJson(request)), { headers });
});
