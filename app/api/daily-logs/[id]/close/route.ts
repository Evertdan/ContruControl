import { getAuthContext } from '@/core/access/application/get-auth-context';
import { closeLog } from '@/core/daily-logs/application/close-log';
import { observed } from '@/lib/server/observed';
import { currentIdentity } from '@/lib/server/session';

type Context = { params: Promise<{ id: string }> };

export const POST = observed('/api/daily-logs/[id]/close', async (_request, { params }: Context) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await closeLog(person, (await params).id), { headers: { 'cache-control': 'no-store' } });
});
