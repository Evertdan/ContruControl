import { getAuthContext } from '@/core/access/application/get-auth-context';
import { cancelPayablePayment } from '@/core/finance/application/pay-payable';
import { observed } from '@/lib/server/observed';
import { readJson } from '@/lib/server/read-json';
import { currentIdentity } from '@/lib/server/session';

type Context = { params: Promise<{ id: string; paymentId: string }> };

export const POST = observed('/api/payables/[id]/payments/[paymentId]/cancel', async (request, { params }: Context) => {
  const person = await getAuthContext(await currentIdentity());
  const { id, paymentId } = await params;
  return Response.json(await cancelPayablePayment(person, id, paymentId, await readJson(request)), { headers: { 'cache-control': 'no-store' } });
});
