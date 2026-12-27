import { createOrganization } from '@/core/access/application/create-organization';
import { observed } from '@/lib/server/observed';
import { readJson } from '@/lib/server/read-json';
import { currentIdentity } from '@/lib/server/session';

export const POST = observed('/api/organizations', async (request) =>
  Response.json(await createOrganization(await currentIdentity(), await readJson(request)), { status: 201, headers: { 'cache-control': 'no-store' } }));
