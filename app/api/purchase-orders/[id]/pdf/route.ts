import { getAuthContext } from '@/core/access/application/get-auth-context';
import { getOrderPdf } from '@/core/orders/application/share-order';
import { observed } from '@/lib/server/observed';
import { pdfAnswer } from '@/lib/server/pdf-answer';
import { currentIdentity } from '@/lib/server/session';

export const GET = observed('/api/purchase-orders/[id]/pdf', async (_request, { params }: { params: Promise<{ id: string }> }) =>
  pdfAnswer(await getOrderPdf(await getAuthContext(await currentIdentity()), (await params).id)));
