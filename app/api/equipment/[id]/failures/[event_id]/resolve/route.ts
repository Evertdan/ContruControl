import { getAuthContext } from '@/core/access/application/get-auth-context';
import { resolveFailure } from '@/core/equipment/application/failures';
import { observed } from '@/lib/server/observed';
import { readJson } from '@/lib/server/read-json';
import { currentIdentity } from '@/lib/server/session';

export const POST = observed('/api/equipment/[id]/failures/[event_id]/resolve', async (request, { params }: { params: Promise<{ id: string; event_id: string }> }) => {
  const person = await getAuthContext(await currentIdentity());
  const { id, event_id } = await params;
  return Response.json(await resolveFailure(person, id, event_id, await readJson(request)), { headers: { 'cache-control': 'no-store' } });
});
