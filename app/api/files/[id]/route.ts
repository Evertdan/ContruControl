import { getAuthContext } from '@/core/access/application/get-auth-context';
import { fileServices, openFile } from '@/core/files/application/files';
import { observed } from '@/lib/server/observed';
import { currentIdentity } from '@/lib/server/session';

export const GET = observed('/api/files/[id]', async (request, { params }: { params: Promise<{ id: string }> }) => {
  const person = await getAuthContext(await currentIdentity());
  const query = new URL(request.url).searchParams;
  const location = await openFile(fileServices(), person, (await params).id, { thumbnail: query.get('size') === 'thumbnail', download: query.get('download') === 'true' });
  // Keeping the answer would keep an address that ends.
  return new Response(null, { status: 302, headers: { location, 'cache-control': 'no-store' } });
});
