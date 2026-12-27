import { enterCompany } from '@/core/access/application/own-companies';
import { observed } from '@/lib/server/observed';
import { currentIdentity } from '@/lib/server/session';

export const POST = observed('/api/organizations/[id]/enter', async (_request, { params }: { params: Promise<{ id: string }> }) =>
  Response.json(await enterCompany(await currentIdentity(), (await params).id), { headers: { 'cache-control': 'no-store' } }));
