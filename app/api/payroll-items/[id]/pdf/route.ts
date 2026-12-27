import { getAuthContext } from '@/core/access/application/get-auth-context';
import { getReceiptPdf } from '@/core/people/application/receipt-pdf';
import { observed } from '@/lib/server/observed';
import { pdfAnswer } from '@/lib/server/pdf-answer';
import { currentIdentity } from '@/lib/server/session';

export const GET = observed('/api/payroll-items/[id]/pdf', async (_request, { params }: { params: Promise<{ id: string }> }) =>
  pdfAnswer(await getReceiptPdf(await getAuthContext(await currentIdentity()), (await params).id)));
