import { getAuthContext } from '@/core/access/application/get-auth-context';
import { closeAccount } from '@/core/account/application/close-account';
import { observed } from '@/lib/server/observed';
import { readJson } from '@/lib/server/read-json';
import { currentIdentity } from '@/lib/server/session';

export const POST = observed('/api/account/close', async (request) => Response.json(await closeAccount(await getAuthContext(await currentIdentity()), await readJson(request)), { headers: { 'cache-control': 'no-store' } }));
