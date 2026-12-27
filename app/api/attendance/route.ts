import { getAuthContext } from '@/core/access/application/get-auth-context';
import { getDay, saveDay } from '@/core/people/application/attendance';
import { observed } from '@/lib/server/observed';
import { readJson } from '@/lib/server/read-json';
import { currentIdentity } from '@/lib/server/session';

const headers = { 'cache-control': 'no-store' };

export const GET = observed('/api/attendance', async (request) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await getDay(person, new URL(request.url).searchParams), { headers });
});

export const PUT = observed('/api/attendance', async (request) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await saveDay(person, await readJson(request)), { headers });
});
