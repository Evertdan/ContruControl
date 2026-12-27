import { getAuthContext } from '@/core/access/application/get-auth-context';
import { createExpense, createIncome, getMovements } from '@/core/finance/application/expenses';
import { observed } from '@/lib/server/observed';
import { readJson } from '@/lib/server/read-json';
import { currentIdentity } from '@/lib/server/session';

const headers = { 'cache-control': 'no-store' };

export const GET = observed('/api/transactions', async (request) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await getMovements(person, new URL(request.url).searchParams), { headers });
});

export const POST = observed('/api/transactions', async (request) => {
  const person = await getAuthContext(await currentIdentity());
  const input = await readJson(request);
  const isIncome = (input as { type?: unknown } | null)?.type === 'income';
  const { record, created } = await (isIncome ? createIncome : createExpense)(person, input);
  return Response.json(record, { status: created ? 201 : 200, headers });
});
