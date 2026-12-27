import { getAuthContext } from '@/core/access/application/get-auth-context';
import { payPayrollItem } from '@/core/people/application/receipts';
import { observed } from '@/lib/server/observed';
import { readJson } from '@/lib/server/read-json';
import { currentIdentity } from '@/lib/server/session';

export const POST = observed('/api/payroll-items/[id]/pay', async (request, { params }: { params: Promise<{ id: string }> }) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await payPayrollItem(person, (await params).id, await readJson(request)), { headers: { 'cache-control': 'no-store' } });
});
