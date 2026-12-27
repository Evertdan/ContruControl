import { getAuthContext } from '@/core/access/application/get-auth-context';
import { saveLog } from '@/core/daily-logs/application/daily-logs';
import { getLogs } from '@/core/daily-logs/application/list-logs';
import { observed } from '@/lib/server/observed';
import { readJson } from '@/lib/server/read-json';
import { currentIdentity } from '@/lib/server/session';

export const GET = observed('/api/daily-logs', async (request) =>
  Response.json(await getLogs(await getAuthContext(await currentIdentity()), new URL(request.url).searchParams), { headers: { 'cache-control': 'no-store' } }));

export const POST = observed('/api/daily-logs', async (request) => {
  const person = await getAuthContext(await currentIdentity());
  const { record, created } = await saveLog(person, await readJson(request));
  return Response.json(record, { status: created ? 201 : 200, headers: { 'cache-control': 'no-store' } });
});
