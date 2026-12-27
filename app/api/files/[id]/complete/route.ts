import { getAuthContext } from '@/core/access/application/get-auth-context';
import { completeUpload, fileServices } from '@/core/files/application/files';
import { observed } from '@/lib/server/observed';
import { currentIdentity } from '@/lib/server/session';

export const POST = observed('/api/files/[id]/complete', async (_request, { params }: { params: Promise<{ id: string }> }) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await completeUpload(fileServices(), person, (await params).id), { headers: { 'cache-control': 'no-store' } });
});
