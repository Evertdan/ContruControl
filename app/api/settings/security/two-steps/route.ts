import { confirmTwoSteps, readTwoSteps, startTwoSteps, stopTwoSteps } from '@/core/access/application/two-steps';
import { observed } from '@/lib/server/observed';
import { readJson } from '@/lib/server/read-json';
import { currentIdentity } from '@/lib/server/session';

const headers = { 'cache-control': 'no-store' };

export const GET = observed('/api/settings/security/two-steps', async () => Response.json(await readTwoSteps(await currentIdentity()), { headers }));
export const POST = observed('/api/settings/security/two-steps', async (request) => Response.json(await startTwoSteps(await currentIdentity(), await readJson(request), request.headers), { headers }));
export const PUT = observed('/api/settings/security/two-steps', async (request) => {
  await confirmTwoSteps(await currentIdentity(), await readJson(request));
  return new Response(null, { status: 204 });
});
export const DELETE = observed('/api/settings/security/two-steps', async (request) => {
  await stopTwoSteps(await currentIdentity(), await readJson(request), request.headers);
  return new Response(null, { status: 204 });
});
