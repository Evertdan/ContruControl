import { getAuthContext } from '@/core/access/application/get-auth-context';
import { getExpense } from '@/core/finance/application/expenses';
import { observed } from '@/lib/server/observed';
import { currentIdentity } from '@/lib/server/session';

export const GET = observed('/api/transactions/[id]', async (_request, { params }: { params: Promise<{ id: string }> }) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await getExpense(person, (await params).id), { headers: { 'cache-control': 'no-store' } });
});
