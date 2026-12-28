import { editProfile, readProfile } from '@/core/access/application/profile';
import { observed } from '@/lib/server/observed';
import { readJson } from '@/lib/server/read-json';
import { currentIdentity } from '@/lib/server/session';

const headers = { 'cache-control': 'no-store' };

export const GET = observed('/api/settings/profile', async () => Response.json(await readProfile(await currentIdentity()), { headers }));

export const PATCH = observed('/api/settings/profile', async (request) => Response.json(await editProfile(await currentIdentity(), await readJson(request)), { headers }));
