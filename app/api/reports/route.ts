import { getAuthContext } from '@/core/access/application/get-auth-context';
import { getReport } from '@/core/finance/application/report-pdf';
import { observed } from '@/lib/server/observed';
import { pdfAnswer } from '@/lib/server/pdf-answer';
import { readJson } from '@/lib/server/read-json';
import { currentIdentity } from '@/lib/server/session';

export const POST = observed('/api/reports', async (request) => {
  const person = await getAuthContext(await currentIdentity());
  return pdfAnswer(await getReport(person, await readJson(request)));
});
