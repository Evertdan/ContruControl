import { getAuthContext } from '@/core/access/application/get-auth-context';
import { editReceivable, getReceivable } from '@/core/finance/application/receivables';
import { observed } from '@/lib/server/observed';
import { readJson } from '@/lib/server/read-json';
import { currentIdentity } from '@/lib/server/session';

type Context = { params: Promise<{ id: string }> };

export const GET = observed('/api/receivables/[id]', async (_request, { params }: Context) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await getReceivable(person, (await params).id), { headers: { 'cache-control': 'no-store' } });
});

export const PATCH = observed('/api/receivables/[id]', async (request, { params }: Context) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await editReceivable(person, (await params).id, await readJson(request)), { headers: { 'cache-control': 'no-store' } });
});
