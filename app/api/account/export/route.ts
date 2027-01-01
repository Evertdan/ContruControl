import { getAuthContext } from '@/core/access/application/get-auth-context';
import { exportAccount, lastCopy } from '@/core/account/application/export-account';
import { observed } from '@/lib/server/observed';
import { readJson } from '@/lib/server/read-json';
import { currentIdentity } from '@/lib/server/session';

export const POST = observed('/api/account/export', async (request) => {
  const parts = await exportAccount(await getAuthContext(await currentIdentity()), await readJson(request));
  const headers = { 'cache-control': 'no-store' };
  return parts ? Response.json({ status: 'ready', parts }, { headers }) : Response.json({ status: 'pending' }, { status: 202, headers: { ...headers, 'retry-after': '10' } });
});

export const GET = observed('/api/account/export', async () => Response.json(await lastCopy(await getAuthContext(await currentIdentity())), { headers: { 'cache-control': 'no-store' } }));
