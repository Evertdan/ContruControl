import { getAuthContext } from '@/core/access/application/get-auth-context';
import { addNote } from '@/core/daily-logs/application/close-log';
import { observed } from '@/lib/server/observed';
import { readJson } from '@/lib/server/read-json';
import { currentIdentity } from '@/lib/server/session';

type Context = { params: Promise<{ id: string }> };

export const POST = observed('/api/daily-logs/[id]/notes', async (request, { params }: Context) => {
  const person = await getAuthContext(await currentIdentity());
  const { record, created } = await addNote(person, (await params).id, await readJson(request));
  return Response.json(record, { status: created ? 201 : 200, headers: { 'cache-control': 'no-store' } });
});
