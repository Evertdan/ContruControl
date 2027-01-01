import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { POST as MOVE } from '@/app/api/inventory/movements/route';
import { POST as RECEIVE } from '@/app/api/purchase-orders/[id]/receptions/route';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { giveBackGone, refreshCosts } from '@/db/stock';
import { currentIdentity } from '@/lib/server/session';
import { createCompany, signIn } from './fixtures';

vi.mock('@/lib/server/session', () => ({ currentIdentity: vi.fn(async () => null) }));

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
let company: Awaited<ReturnType<typeof createCompany>>;
let [site, place, warehouse, pipe, supplier_id] = ['', '', '', '', ''];
beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  vi.stubEnv('DATABASE_URL', url);
});
/** An exempt project: it gets back what it was charged, so it matters which line leaves. */
beforeEach(async () => {
  company = await createCompany(db);
  site = randomUUID();
  await run(sql`insert into projects (id, organization_id, created_by, client_id, name, location, contract_cents, tax_kind, tax_rate, start_date, execution_days) select ${site}, organization_id, 'user', client_id, 'Casa exenta', location, 100, 'exempt', 0, start_date, 30 from projects where id = ${company.project}`);
  place = (await run(sql`select id from inventory_locations where project_id = ${site}`))[0]!.id as string;
  warehouse = await add('inventory_locations', { name: 'Bodega central', kind: 'warehouse' });
  pipe = await add('materials', { name: 'Tubo', unit: 'pza' });
  supplier_id = await add('suppliers', { name: 'Materiales del Centro' });
  vi.mocked(currentIdentity).mockResolvedValue(await signIn(company, 'admin'));
});
afterAll(() => db.$client.end());

const run = async (query: ReturnType<typeof sql>) => (await company.run((tx) => tx.execute(query))).rows;
async function add(table: string, fields: Record<string, unknown>) {
  const all = Object.entries({ id: randomUUID(), organization_id: company.id, created_by: 'user', ...fields });
  await run(sql`insert into ${sql.identifier(table)} (${sql.join(all.map(([name]) => sql.identifier(name)), sql`, `)}) values (${sql.join(all.map(([, value]) => sql`${value}`), sql`, `)})`);
  return all[0]![1] as string;
}
type Line = { quantity: number; price: number };
/** Two ids in a known order, which changes with `swapped`. */
const pair = (swapped: boolean) => { const ids = [randomUUID(), randomUUID()].sort(); return swapped ? ids.reverse() : ids; };
/** An order of the same material without VAT. Its lines are saved from the last one to the first. */
async function ask(lines: Line[], { ids = lines.map(() => randomUUID()) }: { ids?: string[] } = {}) {
  const total = lines.reduce((sum, { quantity, price }) => sum + quantity * price, 0);
  const order = await add('purchase_orders', { supplier_id, project_id: site, location_id: place, tax_rate: 0, status: 'approved', folio: `PED-${randomUUID()}`, subtotal_cents: total, tax_cents: 0, total_cents: total });
  for (const [index, { quantity, price }] of [...lines.entries()].reverse()) {
    const product_id = await add('products', { supplier_id, material_id: pipe, name: 'Tubo', unit: 'pza', current_price_cents: price });
    await add('purchase_order_items', { id: ids[index], order_id: order, product_id, product_name: 'Tubo', unit: 'pza', quantity, unit_price_cents: price, total_cents: quantity * price, position: index + 1 });
  }
  return { order, ids };
}
/** A delivery as it was saved before: all its lines at the same time, with the ids that the test says. */
async function saved(lines: Line[], { movements = lines.map(() => randomUUID()), entries = lines.map(() => randomUUID()) }: { movements?: string[]; entries?: string[] }) {
  const { order, ids } = await ask(lines);
  const reception = await add('receptions', { order_id: order, received_at: '2026-01-10T16:00:00Z', received_by: 'user' });
  const at = (await run(sql`select clock_timestamp()::text as at`))[0]!.at;
  const items: string[] = [];
  for (const [index, { quantity, price }] of lines.entries()) {
    const item = await add('reception_items', { reception_id: reception, order_item_id: ids[index], ok_quantity: quantity, total_cents: quantity * price });
    await add('stock_movements', { id: movements[index], material_id: pipe, type: 'reception', to_location_id: place, quantity, unit_cost_cents: price, occurred_on: '2026-01-10', reception_item_id: item, created_at: at });
    await add('cost_entries', { id: entries[index], project_id: site, category: 'materials', occurred_on: '2026-01-10', amount_cents: quantity * price, source_type: 'reception_item', source_id: item });
    items.push(item);
  }
  await company.run((tx) => refreshCosts(tx, reception, true));
  return items;
}
/** Moves some pipe and answers what it charged, or gave back, to the project. */
async function move(from: string, to: string, quantity: string) {
  const id = randomUUID();
  const { status } = await MOVE(new Request('https://app.test/', { method: 'POST', body: JSON.stringify({ id, material_id: pipe, type: 'transfer', from_location_id: from, to_location_id: to, quantity, carried_by: 'Luis' }) }));
  expect(status).toBe(201);
  return (await run(sql`select amount_cents::int as cents from cost_entries where source_id = ${id}`)).map(({ cents }) => cents);
}
const receive = async (order: string, items: object[]) => {
  const answer = await RECEIVE(new Request('https://app.test/', { method: 'POST', body: JSON.stringify({ id: randomUUID(), received_at: '2026-01-10T16:00:00.000Z', items }) }), { params: Promise.resolve({ id: order }) });
  expect(answer.status).toBe(201);
};
const two: Line[] = [{ quantity: 4, price: 100_00 }, { quantity: 4, price: 250_00 }];

test.each([false, true])('a delivery saved before, with one time for its lines, leaves in the order in which part of it already left (swapped: %s)', async (swapped) => {
  const movements = pair(swapped);
  await saved(two, { movements });
  // What was read as the last one, by id, already went back whole.
  const [gone, left] = swapped ? [two[0]!, two[1]!] : [two[1]!, two[0]!];
  const cents = gone.quantity * gone.price;
  const id = await add('stock_movements', { material_id: pipe, type: 'transfer', from_location_id: place, to_location_id: warehouse, quantity: 4, unit_cost_cents: gone.price, occurred_on: '2026-01-11', subtotal_cents: cents, total_cents: cents });
  await add('cost_entries', { project_id: site, category: 'materials', occurred_on: '2026-01-11', amount_cents: -cents, source_type: 'stock_movement', source_id: id });
  expect([await move(place, warehouse, '3'), await move(place, warehouse, '1')]).toEqual([[-3 * left.price], [-left.price]]);
});

test.each([false, true])('a new delivery leaves from the last line of the order, whatever the ids are (swapped: %s)', async (swapped) => {
  const { order, ids } = await ask(two, { ids: pair(swapped) });
  await receive(order, [1, 0].map((index) => ({ order_item_id: ids[index], ok_quantity: '4' })));
  expect([await move(place, warehouse, '3'), await move(place, warehouse, '3'), await move(place, warehouse, '2')]).toEqual([[-750_00], [-450_00], [-200_00]]);
});

test.each([false, true])('what had already left goes back to each line with the same cents (swapped: %s)', async (swapped) => {
  await move(place, warehouse, '1');
  const items = await saved([{ quantity: 1, price: 1_01 }, { quantity: 1, price: 1_01 }], { entries: pair(swapped) });
  await company.run((tx) => giveBackGone(tx, { organizationId: company.id, userId: 'user' }, items));
  const back = await run(sql`select e.source_id as item, b.amount_cents::int as cents from cost_entries b join cost_entries e on e.id = b.source_id where b.source_type = 'reversal'`);
  expect(items.map((item) => back.find((one) => one.item === item)?.cents)).toEqual([-51, -50]);
});

test('the lines of a delivery enter as they are in the order, however they are sent', async () => {
  const { order, ids } = await ask([...two, { quantity: 1, price: 50_00 }]);
  await receive(order, [2, 0, 1].map((index) => ({ order_item_id: ids[index], ok_quantity: index === 2 ? '1' : '4' })));
  const entered = await run(sql`select r.order_item_id as line, s.created_at::text as at from stock_movements s join reception_items r on r.id = s.reception_item_id order by s.created_at`);
  expect(entered.map(({ line }) => line)).toEqual(ids);
  expect(new Set(entered.map(({ at }) => at)).size).toBe(3);
  expect(await move(place, warehouse, '2')).toEqual([-300_00]);
});

test('deliveries of one line leave as before: the last that came goes first', async () => {
  for (const line of two) {
    const { order, ids } = await ask([line]);
    await receive(order, [{ order_item_id: ids[0], ok_quantity: '4' }]);
  }
  expect([await move(place, warehouse, '3'), await move(place, warehouse, '3'), await move(place, warehouse, '2')]).toEqual([[-750_00], [-450_00], [-200_00]]);
});
