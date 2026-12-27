import { getPublicQuotePdf } from '@/core/quotes/application/quote-pdf';
import { observed } from '@/lib/server/observed';
import { pdfAnswer } from '@/lib/server/pdf-answer';
import { addressOf, createLimit } from '@/lib/server/rate-limit';

// While the PDF is drawn the page asks every 2 seconds, so one download can be several requests.
const limit = createLimit(60, 10 * 60_000);

export const GET = observed('/api/public/quotes/[token]/pdf', async (request, { params }: { params: Promise<{ token: string }> }) => {
  limit(addressOf(request));
  return pdfAnswer(await getPublicQuotePdf((await params).token));
});
