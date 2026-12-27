import { getAuthContext } from '@/core/access/application/get-auth-context';
import { fileServices, requestUpload } from '@/core/files/application/files';
import { observed } from '@/lib/server/observed';
import { readJson } from '@/lib/server/read-json';
import { currentIdentity } from '@/lib/server/session';

export const POST = observed('/api/files', async (request) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await requestUpload(fileServices(), person, await readJson(request)), { headers: { 'cache-control': 'no-store' } });
});
