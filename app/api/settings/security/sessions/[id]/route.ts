import { closeSession } from '@/core/access/application/security';
import { observed } from '@/lib/server/observed';
import { currentIdentity } from '@/lib/server/session';

export const DELETE = observed('/api/settings/security/sessions/[id]', async (_request, { params }: { params: Promise<{ id: string }> }) => {
  await closeSession(await currentIdentity(), (await params).id);
  return new Response(null, { status: 204 });
});
