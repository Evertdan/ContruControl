import { accept } from '@/core/access/application/accept-invitation';
import { observed } from '@/lib/server/observed';
import { currentIdentity } from '@/lib/server/session';

export const POST = observed('/api/invitations/[token]/accept', async (_request, { params }: { params: Promise<{ token: string }> }) =>
  Response.json(await accept(await currentIdentity(), (await params).token), { headers: { 'cache-control': 'no-store' } }));
