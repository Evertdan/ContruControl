import { changePhoto, readPhoto, readProfile } from '@/core/access/application/profile';
import { observed } from '@/lib/server/observed';
import { readUpload } from '@/lib/server/read-upload';
import { currentIdentity } from '@/lib/server/session';

const headers = { 'cache-control': 'no-store' };

export const GET = observed('/api/settings/profile/photo', async () =>
  new Response(await readPhoto(await currentIdentity()), { headers: { ...headers, 'content-type': 'image/jpeg', 'x-content-type-options': 'nosniff' } }));

/** The body is the image itself. */
export const PUT = observed('/api/settings/profile/photo', async (request) => {
  const person = await currentIdentity();
  await readProfile(person); // before reading the image
  return Response.json(await changePhoto(person, await readUpload(request, 10, 'Elige una imagen.')), { headers });
});

export const DELETE = observed('/api/settings/profile/photo', async () => Response.json(await changePhoto(await currentIdentity(), null), { headers }));
