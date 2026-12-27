import { getAuthContext } from '@/core/access/application/get-auth-context';
import { editOrganization, getOrganization } from '@/core/settings/application/organization';
import { observed } from '@/lib/server/observed';
import { readJson } from '@/lib/server/read-json';
import { currentIdentity } from '@/lib/server/session';

const headers = { 'cache-control': 'no-store' };

export const GET = observed('/api/settings/organization', async () => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await getOrganization(person), { headers });
});

export const PATCH = observed('/api/settings/organization', async (request) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await editOrganization(person, await readJson(request)), { headers });
});
