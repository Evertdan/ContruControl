import { getAuthContext } from '@/core/access/application/get-auth-context';
import { closeAccount, readClosing } from '@/core/account/application/close-account';
import { observed } from '@/lib/server/observed';
import { readJson } from '@/lib/server/read-json';
import { currentIdentity } from '@/lib/server/session';

const headers = { 'cache-control': 'no-store' };
export const GET = observed('/api/account/close', async () => Response.json(await readClosing(await getAuthContext(await currentIdentity())), { headers }));
export const POST = observed('/api/account/close', async (request) => Response.json(await closeAccount(await getAuthContext(await currentIdentity()), await readJson(request)), { headers }));
