import { getAuthContext } from '@/core/access/application/get-auth-context';
import { changePeriod, getPeriod } from '@/core/people/application/payroll';
import { observed } from '@/lib/server/observed';
import { readJson } from '@/lib/server/read-json';
import { currentIdentity } from '@/lib/server/session';

type Context = { params: Promise<{ id: string }> };
const headers = { 'cache-control': 'no-store' };

export const GET = observed('/api/payroll-periods/[id]', async (_request, { params }: Context) =>
  Response.json(await getPeriod(await getAuthContext(await currentIdentity()), (await params).id), { headers }));

export const PATCH = observed('/api/payroll-periods/[id]', async (request, { params }: Context) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await changePeriod(person, (await params).id, await readJson(request)), { headers });
});
