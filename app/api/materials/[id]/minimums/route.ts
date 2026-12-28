import { getAuthContext } from '@/core/access/application/get-auth-context';
import { setMaterialMinimum } from '@/core/inventory/application/minimums';
import { observed } from '@/lib/server/observed';
import { readJson } from '@/lib/server/read-json';
import { currentIdentity } from '@/lib/server/session';

export const PUT = observed('/api/materials/[id]/minimums', async (request, { params }: { params: Promise<{ id: string }> }) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await setMaterialMinimum(person, (await params).id, await readJson(request)), { headers: { 'cache-control': 'no-store' } });
});
