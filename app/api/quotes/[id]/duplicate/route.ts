import { getAuthContext } from '@/core/access/application/get-auth-context';
import { duplicateQuote } from '@/core/quotes/application/quotes';
import { observed } from '@/lib/server/observed';
import { readJson } from '@/lib/server/read-json';
import { currentIdentity } from '@/lib/server/session';

export const POST = observed('/api/quotes/[id]/duplicate', async (request, { params }: { params: Promise<{ id: string }> }) => {
  const person = await getAuthContext(await currentIdentity());
  const { record, created } = await duplicateQuote(person, (await params).id, await readJson(request));
  return Response.json(record, { status: created ? 201 : 200, headers: { 'cache-control': 'no-store' } });
});
