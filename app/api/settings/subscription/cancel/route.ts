import { getAuthContext } from '@/core/access/application/get-auth-context';
import { cancelPlan, keepPlan } from '@/core/billing/application/hire';
import { AppError } from '@/core/shared/errors';
import { observed } from '@/lib/server/observed';
import { addressOf } from '@/lib/server/rate-limit';
import { formBytes, readJson } from '@/lib/server/read-json';
import { currentIdentity } from '@/lib/server/session';

const headers = { 'cache-control': 'no-store' };
export const POST = observed('/api/settings/subscription/cancel', async (request) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await cancelPlan(person, await readJson(request, formBytes)), { headers });
});
export const DELETE = observed('/api/settings/subscription/cancel', async (request) => {
  const person = await getAuthContext(await currentIdentity());
  // An app that was open since before shows neither the date nor the amount, and sends nothing.
  const asked = await readJson(request, formBytes).catch(() => { throw new AppError('APP_OUTDATED', 'Hay una versión nueva de la app. Actualiza la página.'); });
  return Response.json(await keepPlan(person, asked, addressOf(request)), { headers });
});
