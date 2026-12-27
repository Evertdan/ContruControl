import { getAuthContext } from '@/core/access/application/get-auth-context';
import { editEmployee, getEmployee } from '@/core/people/application/employees';
import { observed } from '@/lib/server/observed';
import { readJson } from '@/lib/server/read-json';
import { currentIdentity } from '@/lib/server/session';

type Context = { params: Promise<{ id: string }> };
const headers = { 'cache-control': 'no-store' };

export const GET = observed('/api/employees/[id]', async (_request, { params }: Context) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await getEmployee(person, (await params).id), { headers });
});

export const PATCH = observed('/api/employees/[id]', async (request, { params }: Context) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await editEmployee(person, (await params).id, await readJson(request)), { headers });
});
