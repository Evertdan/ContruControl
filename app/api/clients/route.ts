import { getAuthContext } from '@/core/access/application/get-auth-context';
import { createClient, getClients } from '@/core/clients/application/clients';
import { observed } from '@/lib/server/observed';
import { readPage } from '@/lib/server/page';
import { readJson } from '@/lib/server/read-json';
import { currentIdentity } from '@/lib/server/session';

const headers = { 'cache-control': 'no-store' };

export const GET = observed('/api/clients', async (request) => {
  const person = await getAuthContext(await currentIdentity());
  const query = new URL(request.url).searchParams;
  return Response.json(await getClients(person, readPage(query), query.get('archived') === 'true'), { headers });
});

export const POST = observed('/api/clients', async (request) => {
  const person = await getAuthContext(await currentIdentity());
  const { client, created } = await createClient(person, await readJson(request));
  return Response.json(client, { status: created ? 201 : 200, headers });
});
