import { listSessions } from '@/core/access/application/security';
import { observed } from '@/lib/server/observed';
import { currentIdentity } from '@/lib/server/session';

export const GET = observed('/api/settings/security/sessions', async () => Response.json({ items: await listSessions(await currentIdentity()) }, { headers: { 'cache-control': 'no-store' } }));
