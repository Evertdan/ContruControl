import { getAuthContext } from '@/core/access/application/get-auth-context';
import { changePlan, previewChange } from '@/core/billing/application/change-plan';
import { observed } from '@/lib/server/observed';
import { addressOf } from '@/lib/server/rate-limit';
import { formBytes, readJson } from '@/lib/server/read-json';
import { currentIdentity } from '@/lib/server/session';

const headers = { 'cache-control': 'no-store' };
export const GET = observed('/api/settings/subscription/change', async (request) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await previewChange(person, Object.fromEntries(new URL(request.url).searchParams)), { headers });
});
export const POST = observed('/api/settings/subscription/change', async (request) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await changePlan(person, await readJson(request, formBytes), addressOf(request)), { headers });
});
