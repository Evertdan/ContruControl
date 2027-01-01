import { getAuthContext } from '@/core/access/application/get-auth-context';
import { getClientsReport } from '@/core/finance/application/reports';
import { observed } from '@/lib/server/observed';
import { limitExpensive } from '@/lib/server/rate-limit';
import { currentIdentity } from '@/lib/server/session';

export const GET = observed('/api/reports/clients', async () => {
  const person = await getAuthContext(await currentIdentity());
  limitExpensive('reports/clients', person);
  return Response.json(await getClientsReport(person), { headers: { 'cache-control': 'no-store' } });
});
