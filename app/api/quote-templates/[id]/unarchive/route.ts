import { getAuthContext } from '@/core/access/application/get-auth-context';
import { archiveTemplate } from '@/core/templates/application/templates';
import { observed } from '@/lib/server/observed';
import { currentIdentity } from '@/lib/server/session';

export const POST = observed('/api/quote-templates/[id]/unarchive', async (_request, { params }: { params: Promise<{ id: string }> }) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await archiveTemplate(person, (await params).id, false), { headers: { 'cache-control': 'no-store' } });
});
