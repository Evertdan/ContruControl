import { getAuthContext } from '@/core/access/application/get-auth-context';
import { getLogPdf } from '@/core/daily-logs/application/log-pdf';
import { observed } from '@/lib/server/observed';
import { pdfAnswer } from '@/lib/server/pdf-answer';
import { currentIdentity } from '@/lib/server/session';

export const GET = observed('/api/daily-logs/[id]/pdf', async (_request, { params }: { params: Promise<{ id: string }> }) =>
  pdfAnswer(await getLogPdf(await getAuthContext(await currentIdentity()), (await params).id)));
