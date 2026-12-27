import { getAuthContext } from '@/core/access/application/get-auth-context';
import { changeLogo, removeLogo } from '@/core/settings/application/logo';
import { AppError } from '@/core/shared/errors';
import { authorize } from '@/core/shared/permissions';
import { observed } from '@/lib/server/observed';
import { readUpload } from '@/lib/server/read-upload';
import { currentIdentity } from '@/lib/server/session';

const headers = { 'cache-control': 'no-store' };
async function start(request: Request) {
  const person = await getAuthContext(await currentIdentity());
  authorize(person, 'organization.update'); // before reading the image
  const version = Number(new URL(request.url).searchParams.get('version'));
  if (!Number.isSafeInteger(version) || version < 1) throw new AppError('VALIDATION_FAILED', 'Falta la versión de los datos de la empresa.');
  return { person, version };
}

/** The body is the image itself. */
export const PUT = observed('/api/settings/organization/logo', async (request) => {
  const { person, version } = await start(request);
  return Response.json(await changeLogo(person, version, await readUpload(request, 2, 'Elige una imagen.')), { headers });
});

export const DELETE = observed('/api/settings/organization/logo', async (request) => {
  const { person, version } = await start(request);
  return Response.json(await removeLogo(person, version), { headers });
});
