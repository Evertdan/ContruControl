import { getAuthContext } from '@/core/access/application/get-auth-context';
import { getCollectionPdf } from '@/core/finance/application/collection-pdf';
import { observed } from '@/lib/server/observed';
import { pdfAnswer } from '@/lib/server/pdf-answer';
import { currentIdentity } from '@/lib/server/session';

export const GET = observed('/api/receivables/[id]/payments/[paymentId]/pdf', async (_request, { params }: { params: Promise<{ id: string; paymentId: string }> }) => {
  const { id, paymentId } = await params;
  return pdfAnswer(await getCollectionPdf(await getAuthContext(await currentIdentity()), id, paymentId));
});
