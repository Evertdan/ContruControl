import { getAuthContext } from '@/core/access/application/get-auth-context';
import { getPhotos } from '@/core/daily-logs/application/photos';
import { observed } from '@/lib/server/observed';
import { currentIdentity } from '@/lib/server/session';

export const GET = observed('/api/projects/[id]/photos', async (request, { params }: { params: Promise<{ id: string }> }) =>
  Response.json(await getPhotos(await getAuthContext(await currentIdentity()), (await params).id, new URL(request.url).searchParams), { headers: { 'cache-control': 'no-store' } }));
