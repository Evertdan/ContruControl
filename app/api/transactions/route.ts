import { getAuthContext } from '@/core/access/application/get-auth-context';
import { createExpense } from '@/core/finance/application/expenses';
import { observed } from '@/lib/server/observed';
import { readJson } from '@/lib/server/read-json';
import { currentIdentity } from '@/lib/server/session';

export const POST = observed('/api/transactions', async (request) => {
  const person = await getAuthContext(await currentIdentity());
  const { record, created } = await createExpense(person, await readJson(request));
  return Response.json(record, { status: created ? 201 : 200, headers: { 'cache-control': 'no-store' } });
});
