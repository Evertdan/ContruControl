import { checkSystem } from '@/core/system/application/check-system';

export const dynamic = 'force-dynamic';

export async function GET() {
  const status = await checkSystem();
  return Response.json(status, { status: status.state === 'down' ? 503 : 200, headers: { 'cache-control': 'no-store' } });
}
