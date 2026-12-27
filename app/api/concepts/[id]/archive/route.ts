import { getAuthContext } from '@/core/access/application/get-auth-context';
import { archiveConcept } from '@/core/concepts/application/concepts';
import { observed } from '@/lib/server/observed';
import { currentIdentity } from '@/lib/server/session';

export const POST = observed('/api/concepts/[id]/archive', async (_request, { params }: { params: Promise<{ id: string }> }) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await archiveConcept(person, (await params).id, true), { headers: { 'cache-control': 'no-store' } });
});
