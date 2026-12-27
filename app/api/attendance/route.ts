import { getAuthContext } from '@/core/access/application/get-auth-context';
import { getDay, saveDay } from '@/core/people/application/attendance';
import { getWeek, getWorkerDays } from '@/core/people/application/attendance-period';
import { observed } from '@/lib/server/observed';
import { readJson } from '@/lib/server/read-json';
import { currentIdentity } from '@/lib/server/session';

const headers = { 'cache-control': 'no-store' };

export const GET = observed('/api/attendance', async (request) => {
  const person = await getAuthContext(await currentIdentity());
  const query = new URL(request.url).searchParams;
  const read = query.has('employee_id') ? getWorkerDays : query.has('from') ? getWeek : getDay;
  return Response.json(await read(person, query), { headers });
});

export const PUT = observed('/api/attendance', async (request) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await saveDay(person, await readJson(request)), { headers });
});
