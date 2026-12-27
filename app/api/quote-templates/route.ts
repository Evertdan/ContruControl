import { getAuthContext } from '@/core/access/application/get-auth-context';
import { createTemplate, getTemplates } from '@/core/templates/application/templates';
import { observed } from '@/lib/server/observed';
import { readPage } from '@/lib/server/page';
import { readJson } from '@/lib/server/read-json';
import { currentIdentity } from '@/lib/server/session';

const headers = { 'cache-control': 'no-store' };

export const GET = observed('/api/quote-templates', async (request) => {
  const person = await getAuthContext(await currentIdentity());
  const query = new URL(request.url).searchParams;
  return Response.json(await getTemplates(person, readPage(query), query.get('archived') === 'true'), { headers });
});

export const POST = observed('/api/quote-templates', async (request) => {
  const person = await getAuthContext(await currentIdentity());
  const { record, created } = await createTemplate(person, await readJson(request));
  return Response.json(record, { status: created ? 201 : 200, headers });
});
