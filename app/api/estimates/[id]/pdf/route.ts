import { getAuthContext } from '@/core/access/application/get-auth-context';
import { getEstimatePdf } from '@/core/estimates/application/estimate-pdf';
import { observed } from '@/lib/server/observed';
import { pdfAnswer } from '@/lib/server/pdf-answer';
import { currentIdentity } from '@/lib/server/session';

export const GET = observed('/api/estimates/[id]/pdf', async (_request, { params }: { params: Promise<{ id: string }> }) =>
  pdfAnswer(await getEstimatePdf(await getAuthContext(await currentIdentity()), (await params).id)));
