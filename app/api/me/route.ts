import { describeMe } from '@/core/access/application/me';
import { observed } from '@/lib/server/observed';
import { currentIdentity } from '@/lib/server/session';

export const GET = observed('/api/me', async () => Response.json(await describeMe(await currentIdentity()), { headers: { 'cache-control': 'no-store' } }));
