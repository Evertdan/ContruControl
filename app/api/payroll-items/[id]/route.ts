import { getAuthContext } from '@/core/access/application/get-auth-context';
import { getReceipt } from '@/core/people/application/receipts';
import { observed } from '@/lib/server/observed';
import { currentIdentity } from '@/lib/server/session';

export const GET = observed('/api/payroll-items/[id]', async (_request, { params }: { params: Promise<{ id: string }> }) =>
  Response.json(await getReceipt(await getAuthContext(await currentIdentity()), (await params).id), { headers: { 'cache-control': 'no-store' } }));
