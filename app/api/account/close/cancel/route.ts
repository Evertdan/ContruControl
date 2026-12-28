import { getAuthContext } from '@/core/access/application/get-auth-context';
import { keepAccount } from '@/core/account/application/close-account';
import { observed } from '@/lib/server/observed';
import { currentIdentity } from '@/lib/server/session';

export const POST = observed('/api/account/close/cancel', async () => Response.json(await keepAccount(await getAuthContext(await currentIdentity())), { headers: { 'cache-control': 'no-store' } }));
