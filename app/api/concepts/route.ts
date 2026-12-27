import { z } from 'zod';
import { getAuthContext } from '@/core/access/application/get-auth-context';
import { createConcept, getConcepts } from '@/core/concepts/application/concepts';
import { readFields, text } from '@/lib/server/fields';
import { observed } from '@/lib/server/observed';
import { readPage } from '@/lib/server/page';
import { readJson } from '@/lib/server/read-json';
import { currentIdentity } from '@/lib/server/session';

const search = z.object({ q: text(100) });
const headers = { 'cache-control': 'no-store' };

export const GET = observed('/api/concepts', async (request) => {
  const person = await getAuthContext(await currentIdentity());
  const query = new URL(request.url).searchParams;
  return Response.json(await getConcepts(person, readPage(query), query.get('archived') === 'true', readFields(search, { q: query.get('q') ?? '' }, 'Revisa la búsqueda.').q), { headers });
});

export const POST = observed('/api/concepts', async (request) => {
  const person = await getAuthContext(await currentIdentity());
  const { record, created } = await createConcept(person, await readJson(request));
  return Response.json(record, { status: created ? 201 : 200, headers });
});
