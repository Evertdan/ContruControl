import { getAuthContext } from '@/core/access/application/get-auth-context';
import { getPayments } from '@/core/billing/application/hire';
import { observed } from '@/lib/server/observed';
import { currentIdentity } from '@/lib/server/session';

export const GET = observed('/api/settings/subscription/payments', async () => Response.json(await getPayments(await getAuthContext(await currentIdentity())), { headers: { 'cache-control': 'no-store' } }));
