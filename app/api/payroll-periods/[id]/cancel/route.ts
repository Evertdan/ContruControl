import { getAuthContext } from '@/core/access/application/get-auth-context';
import { cancelPeriod } from '@/core/people/application/payroll';
import { observed } from '@/lib/server/observed';
import { readJson } from '@/lib/server/read-json';
import { currentIdentity } from '@/lib/server/session';

export const POST = observed('/api/payroll-periods/[id]/cancel', async (request, { params }: { params: Promise<{ id: string }> }) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await cancelPeriod(person, (await params).id, await readJson(request)), { headers: { 'cache-control': 'no-store' } });
});
