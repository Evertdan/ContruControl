import { getAuthContext } from '@/core/access/application/get-auth-context';
import { collect } from '@/core/finance/application/collect';
import { observed } from '@/lib/server/observed';
import { readJson } from '@/lib/server/read-json';
import { currentIdentity } from '@/lib/server/session';

type Context = { params: Promise<{ id: string }> };

export const POST = observed('/api/receivables/[id]/payments', async (request, { params }: Context) => {
  const person = await getAuthContext(await currentIdentity());
  const { record, created } = await collect(person, (await params).id, await readJson(request));
  return Response.json(record, { status: created ? 201 : 200, headers: { 'cache-control': 'no-store' } });
});
