import { checkSystem } from '@/core/system/application/check-system';
import { observed } from '@/lib/server/observed';

export const dynamic = 'force-dynamic';

/** Anybody can ask, so the database answers once for all of them. */
const seconds = 5;
let last: { until: number; status: ReturnType<typeof checkSystem> } | undefined;
function lastStatus() {
  if (!last || last.until <= Date.now()) last = { until: Date.now() + seconds * 1000, status: checkSystem() };
  return last.status;
}

export const GET = observed('/api/system/status', async () => {
  const status = await lastStatus();
  return Response.json(status, { status: status.state === 'down' ? 503 : 200, headers: { 'cache-control': 'no-store' } });
});
