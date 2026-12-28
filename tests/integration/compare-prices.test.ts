import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { GET as compare } from '@/app/api/materials/[id]/prices/route';
import { GET } from '@/app/api/materials/route';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { currentIdentity } from '@/lib/server/session';
import { createCompany, signIn } from './fixtures';

vi.mock('@/lib/server/session', () => ({ currentIdentity: vi.fn(async () => null) }));

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
let company: Awaited<ReturnType<typeof createCompany>>;
beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  vi.stubEnv('DATABASE_URL', url);
});
beforeEach(async () => { company = await createCompany(db); vi.mocked(currentIdentity).mockResolvedValue(await signIn(company, 'resident')); });
afterAll(() => db.$client.end());

const run = (query: ReturnType<typeof sql>) => company.run((tx) => tx.execute(query));
const add = async (table: string, fields: Record<string, unknown>) => {
  const id = randomUUID();
  const all = Object.entries({ id, organization_id: company.id, created_by: 'user', ...fields });
  await run(sql`insert into ${sql.identifier(table)} (${sql.join(all.map(([name]) => sql.identifier(name)), sql`, `)}) values (${sql.join(all.map(([, value]) => sql`${value}`), sql`, `)})`);
  return id;
};
const material = (name: string, unit: string) => add('materials', { name, unit });
/** A product with its prices, from the oldest. */
async function sells(supplier: string, materialId: string, prices: number[], archived = false) {
  const id = await add('products', { supplier_id: supplier, material_id: materialId, name: 'Producto', unit: 'pza', current_price_cents: prices.at(-1), archived_at: archived ? '2026-01-01' : null });
  for (const [index, cents] of prices.entries()) await add('product_prices', { product_id: id, price_cents: cents, created_at: `2026-01-${10 + index}T18:00:00Z` });
  return id;
}
const answerOf = async (response: Promise<Response>) => { const answer = await response; return { status: answer.status, body: await answer.json() }; };
const offers = (id: string) => answerOf(compare(new Request('https://app.test'), { params: Promise.resolve({ id }) }));

test('it compares who sells the same material, from the cheapest', async () => {
  const cement = await material('Cemento gris 50 kg', 'bulto');
  const [centro, lopez, closed] = [await add('suppliers', { name: 'Materiales del Centro' }), await add('suppliers', { name: 'Ferretería López' }), await add('suppliers', { name: 'Cerrado', archived_at: '2026-01-01' })];
  await sells(centro, cement, [170_00, 175_00, 185_00]);
  await sells(lopez, cement, [179_00]);
  await sells(lopez, cement, [1_00], true);
  await sells(closed, cement, [2_00]);
  const { body } = await offers(cement);
  expect(body).toMatchObject({ name: 'Cemento gris 50 kg', unit: 'bulto' });
  expect(body.offers).toMatchObject([
    { supplier: 'Ferretería López', price_cents: 179_00, over_cheapest_cents: 0, priced_on: '2026-01-10', change_cents: null },
    { supplier: 'Materiales del Centro', price_cents: 185_00, over_cheapest_cents: 6_00, priced_on: '2026-01-12', change_cents: 10_00 },
  ]);
  expect(body.offers).toHaveLength(2);
});

test('the list compares several materials at once, and only when asked', async () => {
  const [cement, rebar] = [await material('Cemento', 'bulto'), await material('Varilla 3/8', 'pza')];
  await material('Arena', 'm³');
  const centro = await add('suppliers', { name: 'Materiales del Centro' });
  await sells(centro, cement, [185_00]);
  await sells(centro, rebar, [95_00]);
  const list = async (query: string) => (await answerOf(GET(new Request(`https://app.test/${query}`)))).body.data;
  expect((await list('?offers=true')).map(({ name, offers: found }: { name: string; offers: { price_cents: number }[] }) => [name, found.map(({ price_cents }) => price_cents)])).toEqual([['Arena', []], ['Cemento', [185_00]], ['Varilla 3/8', [95_00]]]);
  expect((await list(''))[0]).not.toHaveProperty('offers');
});

test('a material of another company does not exist', async () => {
  const foreign = await material('Cemento', 'bulto');
  const other = await createCompany(db);
  vi.mocked(currentIdentity).mockResolvedValue(await signIn(other, 'admin'));
  expect((await offers(foreign)).status).toBe(404);
});
