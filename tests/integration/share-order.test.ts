import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { extractText } from 'unpdf';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { POST as DUPLICATE } from '@/app/api/purchase-orders/[id]/duplicate/route';
import { GET as PDF } from '@/app/api/purchase-orders/[id]/pdf/route';
import { GET as READ } from '@/app/api/purchase-orders/[id]/route';
import { POST as SHARE } from '@/app/api/purchase-orders/[id]/share/route';
import { makeOrderPdf } from '@/core/orders/application/share-order';
import type { Role } from '@/core/shared/permissions';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { currentIdentity } from '@/lib/server/session';
import { createCompany, signIn } from './fixtures';
import { startStorage } from './storage';

vi.mock('@/lib/server/session', () => ({ currentIdentity: vi.fn(async () => null) }));

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
let files: Awaited<ReturnType<typeof startStorage>>;
let company: Awaited<ReturnType<typeof createCompany>>;
let [id, cement, gravel, part] = ['', '', '', ''];
beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  files = await startStorage();
  for (const [name, value] of Object.entries({ DATABASE_URL: url, ...files.variables })) vi.stubEnv(name, value);
});
beforeEach(async () => {
  company = await createCompany(db);
  const supplier = await add('suppliers', { name: 'Materiales del Centro', contact_name: 'Luis Pérez', phone: '7715550133' });
  part = await add('budget_categories', { project_id: company.project, name: 'Cimentación' });
  cement = await add('products', { supplier_id: supplier, name: 'Cemento gris 50 kg', unit: 'bulto', current_price_cents: 200_00 });
  gravel = await add('products', { supplier_id: supplier, name: 'Grava 3/4', unit: 'm³', current_price_cents: 450_00 });
  const [site] = await run(sql`select id from inventory_locations where project_id = ${company.project}`);
  id = await add('purchase_orders', { supplier_id: supplier, project_id: company.project, location_id: site!.id, status: 'approved', folio: 'PED-2026-0045', approved_at: '2026-01-25T18:00:00Z', required_date: '2026-01-30', notes: 'Antes de las 10:00.', subtotal_cents: 11_500_00, tax_cents: 1_840_00, total_cents: 13_340_00 });
  await add('purchase_order_items', { order_id: id, product_id: cement, budget_category_id: part, product_name: 'Cemento gris 50 kg', unit: 'bulto', quantity: 50, unit_price_cents: 185_00, total_cents: 9_250_00, position: 1 });
  await add('purchase_order_items', { order_id: id, product_id: gravel, budget_category_id: part, product_name: 'Grava 3/4', unit: 'm³', quantity: 5, unit_price_cents: 450_00, total_cents: 2_250_00, position: 2 });
  await as('resident');
});
afterAll(async () => {
  await db.$client.end();
  files?.stop();
});

const as = async (role: Role, projects = [company.project]) => vi.mocked(currentIdentity).mockResolvedValue(await signIn(company, role, projects));
const run = async (query: ReturnType<typeof sql>) => (await company.run((tx) => tx.execute(query))).rows;
async function add(table: string, fields: Record<string, unknown>) {
  const key = randomUUID();
  const all = Object.entries({ id: key, organization_id: company.id, created_by: 'user', ...fields });
  await run(sql`insert into ${sql.identifier(table)} (${sql.join(all.map(([name]) => sql.identifier(name)), sql`, `)}) values (${sql.join(all.map(([, value]) => sql`${value}`), sql`, `)})`);
  return key;
}
const ask = async (route: typeof SHARE | typeof PDF, body?: object) => {
  const answer = await route(new Request('https://app.test/', body && { method: 'POST', body: JSON.stringify(body) }), { params: Promise.resolve({ id }) });
  return { status: answer.status, body: await answer.json() };
};
const make = () => makeOrderPdf({ organizationId: company.id, orderId: id });

test('the supplier gets the order in a PDF, drawn again when it changes', async () => {
  expect((await ask(PDF)).status).toBe(202);
  expect((await db.execute(sql`select data from pgboss.job where name = 'order.pdf' and data->>'orderId' = ${id}`)).rows).toEqual([{ data: { organizationId: company.id, orderId: id } }]);
  await make();
  const { body } = await ask(PDF);
  const { text } = await extractText(new Uint8Array(await (await fetch(body.url)).arrayBuffer()), { mergePages: true });
  for (const part of ['Constructora ficticia', 'PED-2026-0045', 'Materiales del Centro', 'Casa de prueba', 'Entrega: 30 ene 2026', '50 bultos', '$9,250.00', '$1,840.00', '$13,340.00', 'Antes de las 10:00.']) expect(text).toContain(part);
  await run(sql`update purchase_orders set notes = 'Por la puerta de atrás.' where id = ${id}`);
  expect((await ask(PDF)).status).toBe(202);
});

test('sharing gives the message and leaves who did it', async () => {
  const { body } = await ask(SHARE, { channel: 'whatsapp' });
  expect(body.whatsapp).toBe(`https://wa.me/527715550133?text=${encodeURIComponent(body.message)}`);
  expect(body.message).toContain('Hola, Luis. Te comparto el pedido PED-2026-0045');
  expect((await ask(READ)).body.shared).toMatchObject({ channel: 'whatsapp', at: expect.any(String) });
  expect((await ask(SHARE, { channel: 'fax' })).status).toBe(422);
  await as('accountant');
  expect([(await ask(SHARE, { channel: 'email' })).status, (await ask(PDF)).status]).toEqual([403, 202]);
  await as('manager', []);
  expect([(await ask(SHARE, { channel: 'email' })).status, (await ask(PDF)).status]).toEqual([404, 404]);
});

test.each(['draft', 'pending_approval', 'rejected', 'cancelled'])('an order that is %s is not shared', async (status) => {
  await run(sql`update purchase_orders set status = ${status} where id = ${id}`);
  for (const answer of [await ask(PDF), await ask(SHARE, { channel: 'whatsapp' })]) expect(answer.body.error.code).toBe('INVALID_TRANSITION');
});

test('repeating makes one draft with the prices of today, and says what is no longer sold', async () => {
  await run(sql`update products set archived_at = now() where id = ${gravel}`);
  const copy = { id: randomUUID() };
  const { status, body } = await ask(DUPLICATE, copy);
  expect(status).toBe(201);
  expect(body).toMatchObject({ id: copy.id, status: 'draft', folio: null, required_date: null, notes: 'Antes de las 10:00.', shared: null, subtotal_cents: 10_000_00, left_out: ['Grava 3/4'], items: [{ product_id: cement, quantity: '50', unit_price_cents: 200_00, budget_category_id: part }] });
  await run(sql`update products set archived_at = null where id = ${gravel}`);
  const again = await ask(DUPLICATE, copy);
  expect([again.status, again.body.items[0].id, again.body.left_out]).toEqual([200, body.items[0].id, ['Grava 3/4']]);
  expect((await run(sql`select count(*)::int as count from purchase_orders`))[0]).toEqual({ count: 2 });
  // With nothing left to order it is an empty draft that names everything.
  await run(sql`update products set archived_at = now()`);
  expect((await ask(DUPLICATE, { id: randomUUID() })).body).toMatchObject({ items: [], total_cents: 0, left_out: ['Cemento gris 50 kg', 'Grava 3/4'] });
  expect((await ask(DUPLICATE, { id })).status).toBe(409);
  await as('accountant');
  expect((await ask(DUPLICATE, { id: randomUUID() })).status).toBe(403);
});
