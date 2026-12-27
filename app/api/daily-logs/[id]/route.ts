import { getAuthContext } from '@/core/access/application/get-auth-context';
import { editLog, getLog } from '@/core/daily-logs/application/daily-logs';
import { observed } from '@/lib/server/observed';
import { readJson } from '@/lib/server/read-json';
import { currentIdentity } from '@/lib/server/session';

type Context = { params: Promise<{ id: string }> };

export const GET = observed('/api/daily-logs/[id]', async (_request, { params }: Context) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await getLog(person, (await params).id), { headers: { 'cache-control': 'no-store' } });
});

export const PATCH = observed('/api/daily-logs/[id]', async (request, { params }: Context) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await editLog(person, (await params).id, await readJson(request)), { headers: { 'cache-control': 'no-store' } });
});
