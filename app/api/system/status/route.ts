import { checkSystem } from '@/core/system/application/check-system';
import { observed } from '@/lib/server/observed';

export const dynamic = 'force-dynamic';

export const GET = observed('/api/system/status', async () => {
  const status = await checkSystem();
  return Response.json(status, { status: status.state === 'down' ? 503 : 200, headers: { 'cache-control': 'no-store' } });
});
