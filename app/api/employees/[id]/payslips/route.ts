import { getAuthContext } from '@/core/access/application/get-auth-context';
import { getPayslips } from '@/core/people/application/receipts';
import { observed } from '@/lib/server/observed';
import { currentIdentity } from '@/lib/server/session';

export const GET = observed('/api/employees/[id]/payslips', async (request, { params }: { params: Promise<{ id: string }> }) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await getPayslips(person, (await params).id, new URL(request.url).searchParams), { headers: { 'cache-control': 'no-store' } });
});
