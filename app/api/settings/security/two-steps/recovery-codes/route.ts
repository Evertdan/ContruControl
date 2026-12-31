import { renewRecoveryCodes } from '@/core/access/application/two-steps';
import { observed } from '@/lib/server/observed';
import { readJson } from '@/lib/server/read-json';
import { currentIdentity } from '@/lib/server/session';

export const POST = observed('/api/settings/security/two-steps/recovery-codes', async (request) => Response.json(await renewRecoveryCodes(await currentIdentity(), await readJson(request), request.headers), { headers: { 'cache-control': 'no-store' } }));
