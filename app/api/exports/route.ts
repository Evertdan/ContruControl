import { getAuthContext } from '@/core/access/application/get-auth-context';
import { exportList } from '@/core/exports/application/export-list';
import { observed } from '@/lib/server/observed';
import { pdfAnswer } from '@/lib/server/pdf-answer';
import { limitExpensive } from '@/lib/server/rate-limit';
import { formBytes, readJson } from '@/lib/server/read-json';
import { currentIdentity } from '@/lib/server/session';

export const POST = observed('/api/exports', async (request) => {
  const person = await getAuthContext(await currentIdentity());
  limitExpensive('exports', person);
  const file = await exportList(person, await readJson(request, formBytes));
  if ('url' in file) return pdfAnswer(file.url);
  return new Response(file.bytes, { headers: { 'content-type': file.type, 'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(file.name)}`, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });
});
