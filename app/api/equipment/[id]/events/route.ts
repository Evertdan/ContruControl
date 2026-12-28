import { getAuthContext } from '@/core/access/application/get-auth-context';
import { registerEvent } from '@/core/equipment/application/events';
import { getHistory } from '@/core/equipment/application/history';
import { observed } from '@/lib/server/observed';
import { readJson } from '@/lib/server/read-json';
import { currentIdentity } from '@/lib/server/session';

const headers = { 'cache-control': 'no-store' };

export const POST = observed('/api/equipment/[id]/events', async (request, { params }: { params: Promise<{ id: string }> }) => {
  const person = await getAuthContext(await currentIdentity());
  const { record, created } = await registerEvent(person, (await params).id, await readJson(request));
  return Response.json(record, { status: created ? 201 : 200, headers });
});

export const GET = observed('/api/equipment/[id]/events', async (request, { params }: { params: Promise<{ id: string }> }) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await getHistory(person, (await params).id, new URL(request.url).searchParams), { headers: { 'cache-control': 'no-store' } });
});
