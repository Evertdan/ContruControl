import { getAuthContext } from '@/core/access/application/get-auth-context';
import { cancelPlan, keepPlan } from '@/core/billing/application/hire';
import { observed } from '@/lib/server/observed';
import { currentIdentity } from '@/lib/server/session';

const headers = { 'cache-control': 'no-store' };
export const POST = observed('/api/settings/subscription/cancel', async () => Response.json(await cancelPlan(await getAuthContext(await currentIdentity())), { headers }));
export const DELETE = observed('/api/settings/subscription/cancel', async () => Response.json(await keepPlan(await getAuthContext(await currentIdentity())), { headers }));
