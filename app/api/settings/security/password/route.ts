import { changePassword } from '@/core/access/application/security';
import { observed } from '@/lib/server/observed';
import { readJson } from '@/lib/server/read-json';
import { currentIdentity } from '@/lib/server/session';

export const POST = observed('/api/settings/security/password', async (request) => {
  await changePassword(await currentIdentity(), await readJson(request), request.headers);
  return new Response(null, { status: 204 });
});
