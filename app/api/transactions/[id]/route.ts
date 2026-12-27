import { getAuthContext } from '@/core/access/application/get-auth-context';
import { editExpense } from '@/core/finance/application/correct-expense';
import { getMovement } from '@/core/finance/application/expenses';
import { observed } from '@/lib/server/observed';
import { readJson } from '@/lib/server/read-json';
import { currentIdentity } from '@/lib/server/session';

type Context = { params: Promise<{ id: string }> };

export const GET = observed('/api/transactions/[id]', async (_request, { params }: Context) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await getMovement(person, (await params).id), { headers: { 'cache-control': 'no-store' } });
});

export const PATCH = observed('/api/transactions/[id]', async (request, { params }: Context) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await editExpense(person, (await params).id, await readJson(request)), { headers: { 'cache-control': 'no-store' } });
});
