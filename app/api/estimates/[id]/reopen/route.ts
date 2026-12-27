import { getAuthContext } from '@/core/access/application/get-auth-context';
import { reopen } from '@/core/estimates/application/change-status';
import { observed } from '@/lib/server/observed';
import { readJson } from '@/lib/server/read-json';
import { currentIdentity } from '@/lib/server/session';

export const POST = observed('/api/estimates/[id]/reopen', async (request, { params }: { params: Promise<{ id: string }> }) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await reopen(person, (await params).id, await readJson(request)), { headers: { 'cache-control': 'no-store' } });
});
