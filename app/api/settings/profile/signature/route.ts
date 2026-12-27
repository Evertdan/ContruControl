import { changeSignature, readSignature, readProfile } from '@/core/access/application/profile';
import { observed } from '@/lib/server/observed';
import { readUpload } from '@/lib/server/read-upload';
import { currentIdentity } from '@/lib/server/session';

const headers = { 'cache-control': 'no-store' };

export const GET = observed('/api/settings/profile/signature', async () =>
  new Response(await readSignature(await currentIdentity()), { headers: { ...headers, 'content-type': 'image/png', 'x-content-type-options': 'nosniff' } }));

/** The body is the PNG that was drawn. */
export const PUT = observed('/api/settings/profile/signature', async (request) => {
  const person = await currentIdentity();
  await readProfile(person); // before reading the image
  return Response.json(await changeSignature(person, await readUpload(request, 1, 'Dibuja tu firma.')), { headers });
});

export const DELETE = observed('/api/settings/profile/signature', async () => Response.json(await changeSignature(await currentIdentity(), null), { headers }));
