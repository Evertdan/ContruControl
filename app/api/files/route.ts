import { getAuthContext } from '@/core/access/application/get-auth-context';
import { fileServices, requestUpload } from '@/core/files/application/files';
import { AppError } from '@/core/shared/errors';
import { observed } from '@/lib/server/observed';
import { readJson } from '@/lib/server/read-json';
import { currentIdentity } from '@/lib/server/session';

export const POST = observed('/api/files', async (request) => {
  const identity = await currentIdentity();
  // Before the membership: a phone that hears of an ended access erases its data. It is not FORBIDDEN, which would give the photo up.
  const captured = request.headers.get('x-account');
  if (identity && captured && captured !== `${identity.userId}/${identity.organizationId}`) throw new AppError('NO_ACTIVE_ORGANIZATION', 'Los datos de este teléfono son de otra cuenta. Entra con ella para sincronizarlos.');
  const person = await getAuthContext(identity);
  return Response.json(await requestUpload(fileServices(), person, await readJson(request)), { headers: { 'cache-control': 'no-store' } });
});
