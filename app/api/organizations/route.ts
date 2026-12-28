import { createOrganization } from '@/core/access/application/create-organization';
import { listCompanies } from '@/core/access/application/own-companies';
import { observed } from '@/lib/server/observed';
import { readJson } from '@/lib/server/read-json';
import { currentIdentity } from '@/lib/server/session';

const headers = { 'cache-control': 'no-store' };

export const GET = observed('/api/organizations', async () => Response.json(await listCompanies(await currentIdentity()), { headers }));

export const POST = observed('/api/organizations', async (request) =>
  Response.json(await createOrganization(await currentIdentity(), await readJson(request)), { status: 201, headers }));
