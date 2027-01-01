import { receiveNotice } from '@/core/billing/application/settle';
import { observed } from '@/lib/server/observed';
import { readUpload } from '@/lib/server/read-upload';

/** The signature is of the exact bytes, so the body is not read as JSON here. */
export const POST = observed('/api/webhooks/billing', async (request) => {
  await receiveNotice(await readUpload(request, 1, 'Falta el aviso.'), request.headers.get('stripe-signature'));
  return new Response(null, { status: 200, headers: { 'cache-control': 'no-store' } });
});
