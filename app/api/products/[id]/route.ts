import { getAuthContext } from '@/core/access/application/get-auth-context';
import { editProduct, getProduct } from '@/core/suppliers/application/products';
import { observed } from '@/lib/server/observed';
import { readJson } from '@/lib/server/read-json';
import { currentIdentity } from '@/lib/server/session';

type Context = { params: Promise<{ id: string }> };
const headers = { 'cache-control': 'no-store' };

export const GET = observed('/api/products/[id]', async (_request, { params }: Context) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await getProduct(person, (await params).id), { headers });
});

export const PATCH = observed('/api/products/[id]', async (request, { params }: Context) => {
  const person = await getAuthContext(await currentIdentity());
  return Response.json(await editProduct(person, (await params).id, await readJson(request)), { headers });
});
