import { randomUUID } from 'node:crypto';
import { globSync } from 'node:fs';
import { setTimeout } from 'node:timers/promises';
import { sql, type SQL } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { applyMigrations } from '@/db/apply-migrations';
import { listMovements, listStock } from '@/db/stock';
import { spentOn } from '@/db/transactions';
import { currentIdentity } from '@/lib/server/session';
import { createCompany, signIn } from './fixtures';

vi.mock('@/lib/server/session', () => ({ currentIdentity: vi.fn(async () => null) }));

const url = process.env.INTEGRATION_DATABASE_URL!;
// Filling takes longer than what the app waits for a query.
const patient = (connectionString: string) => drizzle(new pg.Pool({ connectionString }));
const db = patient(url);
type Company = Awaited<ReturnType<typeof createCompany>>;
let company: Company;
let owner: typeof db;

beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  // No company here has files, so nobody answers at that address.
  for (const [name, value] of Object.entries({ DATABASE_URL: url, STORAGE_ENDPOINT: 'http://127.0.0.1:9', STORAGE_BUCKET: 'files', STORAGE_ACCESS_KEY: 'x', STORAGE_SECRET_KEY: 'x' })) vi.stubEnv(name, value);
  // The other one shares the tables: what is slow with it would get worse with each new customer.
  owner = patient(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  // It checks one person at a time, and here thirty thousand days come together.
  await owner.execute(sql`alter table attendance disable trigger user`);
  for (let i = 0; i < 2; i += 1) await fill((company = await createCompany(db)));
  await owner.execute(sql`alter table attendance enable trigger user`);
}, 900_000);
afterAll(async () => { await db.$client.end(); await owner?.$client.end(); });

/** With 1 it is a whole year and takes several minutes; the usual one finds what stopped working. */
const scale = Number(process.env.PERFORMANCE_SCALE ?? 0.1);
/** A company with a hundred workers and forty projects, after a year. */
async function fill(company: Company) {
  /** `columns` are written for the row number `n`. */
  const many = async (table: string, year: number, columns: Record<string, SQL>) => {
    const count = year < 2_000 ? year : Math.ceil(year * scale);
    await company.run((tx) => tx.execute(sql`
    insert into ${sql.identifier(table)} (id, organization_id, created_by, ${sql.join(Object.keys(columns).map((name) => sql.identifier(name)), sql`, `)})
    select gen_random_uuid(), ${company.id}::uuid, 'user', ${sql.join(Object.values(columns), sql`, `)} from generate_series(1, ${count}) n`));
    await owner.execute(sql`analyze ${sql.identifier(table)}`); // as the database does by itself after a while
  };
  const one = (table: string, place = sql`n`) => sql`(select array_agg(id order by id) from ${sql.identifier(table)})[1 + (${place})::int % (select count(*)::int from ${sql.identifier(table)})]`;
  const [day, amounts] = [sql`date '2026-12-27' - n % 365`, { subtotal_cents: sql`100000 + n`, total_cents: sql`100000 + n` }];
  await many('clients', 300, { name: sql`'Cliente ' || n`, contact_name: sql`'Contacto'`, phone: sql`'5500000000'` });
  await many('projects', 39, { client_id: one('clients'), name: sql`'Obra ' || n`, location: sql`'Puebla'`, contract_cents: sql`100000000`, tax_rate: sql`0.16`, start_date: sql`date '2026-01-05'`, execution_days: sql`400` });
  await many('employees', 100, { name: sql`'Trabajador ' || n`, category: sql`'Albañil'`, daily_wage_cents: sql`50000` });
  await many('employee_projects', 100, { employee_id: one('employees'), project_id: one('projects') });
  await many('attendance', 30_000, { employee_id: one('employees'), project_id: one('projects'), work_date: sql`date '2026-12-27' - n / 100`, day_fraction: sql`1`, daily_wage_cents: sql`50000` });
  await many('budget_categories', 400, { project_id: one('projects'), name: sql`'Partida ' || n` });
  await many('budget_items', 2_000, { project_id: sql`(select project_id from budget_categories where id = ${one('budget_categories')})`, budget_category_id: one('budget_categories'), name: sql`'Concepto ' || n`, unit: sql`'m²'`, quantity: sql`10`, unit_cost_cents: sql`1000`, unit_price_cents: sql`1250`, total_cost_cents: sql`10000`, total_price_cents: sql`12500` });
  await many('transactions', 20_000, { type: sql`case when n % 5 = 0 then 'income' else 'expense' end`, project_id: one('projects'), category: sql`'materials'`, description: sql`'Movimiento ' || n`, occurred_on: day, payment_method: sql`'cash'`, status: sql`case when n % 50 = 0 then 'pending' else 'approved' end`, ...amounts });
  await many('cost_entries', 20_000, { project_id: one('projects'), category: sql`'materials'`, occurred_on: day, amount_cents: sql`100000`, source_type: sql`'transaction'`, source_id: sql`gen_random_uuid()` });
  await many('receivables', 2_000, { project_id: one('projects'), debtor_name: sql`'Cliente'`, source_type: sql`'other'`, description: sql`'Cuenta ' || n`, due_date: day, ...amounts });
  await many('receivable_payments', 3_000, { receivable_id: one('receivables'), paid_on: day, amount_cents: sql`1000`, subtotal_cents: sql`1000`, tax_cents: sql`0`, payment_method: sql`'cash'` });
  await many('concepts', 1_000, { name: sql`'Concepto ' || n`, category: sql`'Obra'`, unit: sql`'m²'`, cost_cents: sql`1000` });
  await many('quotes', 600, { client_id: one('clients'), project_name: sql`'Casa ' || n`, tax_rate: sql`0.16` });
  await many('quote_items', 9_000, { quote_id: one('quotes'), name: sql`'Concepto ' || n`, unit: sql`'m²'`, quantity: sql`1`, unit_cost_cents: sql`1000`, unit_price_cents: sql`1250`, total_cents: sql`1250` });
  await many('daily_logs', 10_000, { project_id: one('projects'), log_date: sql`date '2026-12-27' - n / 40`, type: sql`'visit'`, weather: sql`'sunny'` });
  await many('suppliers', 100, { name: sql`'Proveedor ' || n` });
  await many('materials', 500, { name: sql`'Material ' || n`, unit: sql`'pza'` });
  await many('products', 1_000, { supplier_id: one('suppliers'), material_id: one('materials'), name: sql`'Producto ' || n`, unit: sql`'pza'`, current_price_cents: sql`1000` });
  await many('product_prices', 5_000, { product_id: one('products'), price_cents: sql`1000` });
  await many('inventory_locations', 3, { name: sql`'Bodega ' || n`, kind: sql`'warehouse'` });
  await many('purchase_orders', 3_000, { supplier_id: one('suppliers'), location_id: one('inventory_locations'), project_id: one('projects'), status: sql`case when n % 20 = 0 then 'approved' else 'received' end`, ...amounts });
  await many('purchase_order_items', 9_000, { order_id: one('purchase_orders'), product_id: one('products'), product_name: sql`'Producto'`, unit: sql`'pza'`, quantity: sql`10`, unit_price_cents: sql`1000`, total_cents: sql`10000` });
  await many('receptions', 3_000, { order_id: one('purchase_orders'), received_at: sql`now()`, received_by: sql`'user'` });
  await many('payables', 3_000, { supplier_id: one('suppliers'), project_id: one('projects'), due_date: day, tax_cents: sql`0`, ...amounts });
  await many('payable_payments', 3_000, { payable_id: one('payables'), paid_on: day, amount_cents: sql`1000`, subtotal_cents: sql`1000`, tax_cents: sql`0`, payment_method: sql`'cash'` });
  await many('stock_movements', 20_000, { material_id: one('materials'), type: sql`case when n % 2 = 0 then 'consumption' else 'adjustment' end`, quantity: sql`1`, occurred_on: day, from_location_id: sql`case when n % 2 = 0 then ${one('inventory_locations')} end`, to_location_id: sql`case when n % 2 = 1 then ${one('inventory_locations')} end`, reason: sql`case when n % 2 = 1 then 'Conteo' end` });
  await many('assets', 500, { name: sql`'Taladro ' || n`, location_id: one('inventory_locations') });
  await many('asset_events', 3_000, { asset_id: one('assets'), type: sql`'transferred'` });
  await many('equipment', 60, { name: sql`'Máquina ' || n`, kind: sql`'machinery'`, ownership: sql`'owned'`, monthly_cost_cents: sql`1000000`, monthly_hours: sql`160`, meter_unit: sql`'hours'`, meter_value: sql`1000`, maintenance_interval: sql`250`, project_id: one('projects') });
  await many('equipment_events', 10_000, { equipment_id: one('equipment'), type: sql`'usage'`, occurred_on: day, project_id: one('projects'), cost_cents: sql`1000` });
  await many('cost_simulations', 300, { name: sql`'Simulación ' || n`, price_cents: sql`100000`, target_margin: sql`0.25` });
  await many('audit_log', 50_000, { action: sql`'expense.create'`, entity_type: sql`'expense'`, entity_id: sql`gen_random_uuid()`, project_id: one('projects'), summary: sql`'Registró un gasto.'` });
}

const [goal, calls] = [500, 20];
test('with a year of work, every screen has its data in less than half a second, 95 of every 100 times', { timeout: 900_000 }, async () => {
  const person = await signIn(company, 'admin');
  vi.mocked(currentIdentity).mockResolvedValue(person);
  const { rows } = await company.run((tx) => tx.execute<{ kind: string; id: string }>(sql.join(['projects', 'clients', 'employees', 'quotes', 'suppliers', 'materials', 'products', 'equipment', 'assets', 'receivables', 'payables', 'purchase_orders'].map((table) => sql`(select ${table} as kind, id from ${sql.identifier(table)} order by id limit 1)`), sql` union all `)));
  const ids = Object.fromEntries(rows.map(({ kind, id }) => [kind.replace('_', '-'), id]));
  const project = ids.projects!;
  const queries: Record<string, string> = { attendance: `project_id=${project}&date=2026-12-24`, 'daily-logs': `project_id=${project}`, search: 'q=Obra', 'reports/flow': 'period=year', 'sync/pull': `user_id=${person.userId}&organization_id=${company.id}` };
  // What each person has of their own needs a real session, and is a single record. The price of a change of plan comes from the payment provider.
  const routes = globSync('app/api/**/route.ts').map((file) => file.slice('app/api/'.length, -'/route.ts'.length)).sort()
    .filter((name) => !/^(public|health|system|settings\/(profile|security|subscription\/change))|pdf$|\[(?!id\])/.test(name) && (!name.includes('[') || ids[name.split('/')[0]!]));
  const slow: string[] = [];
  const failed: string[] = [];
  for (const name of routes) {
    const { GET } = (await import(/* @vite-ignore */ `../../app/api/${name}/route.ts`)) as { GET?: (request: Request, context: object) => Promise<Response> };
    if (!GET) continue;
    const measure = async () => {
      const times: number[] = [];
      for (let call = 0; call < calls; call += 1) {
        const start = performance.now();
        const answer = await GET(new Request(`https://app.test/?${queries[name] ?? ''}`), { params: Promise.resolve({ id: ids[name.split('/')[0]!] ?? randomUUID() }) });
        const text = await answer.text();
        times.push(performance.now() - start);
        if (call === 0 && answer.status !== 200 && !failed.some((one) => one.startsWith(`${name} `))) failed.push(`${name} ${answer.status} ${text.slice(0, 200)}`);
      }
      const late = times.sort((a, b) => a - b)[Math.ceil(calls * 0.95) - 1]!;
      if (late > 100) console.info(`${name}: ${Math.round(late)} ms`);
      return late;
    };
    // Another program can stop the machine for half a minute. A slow query is slow every time.
    let late = await measure();
    for (let again = 0; again < 3 && late >= goal; again += 1) {
      await setTimeout(15_000);
      late = Math.min(late, await measure());
    }
    if (late >= goal) slow.push(`${name}: ${Math.round(late)} ms`);
  }
  expect({ slow, failed }).toEqual({ slow: [], failed: [] });
});

test('the stock is added up once, even when the database joins row by row', async () => {
  const time = await company.run(async (tx) => {
    // With few rows it sometimes chooses this by itself. The app always works without jit.
    for (const option of ['jit', 'enable_hashjoin', 'enable_mergejoin', 'enable_material', 'enable_memoize']) await tx.execute(sql`select set_config(${option}, 'off', true)`);
    const start = performance.now();
    await listStock(tx, { limit: 50 }, { q: '', low: false });
    return performance.now() - start;
  });
  expect(time).toBeLessThan(goal);
});

test('the history of the inventory is quick also when the database chooses a bad plan', async () => {
  const time = await company.run(async (tx) => {
    for (const name of ['jit', 'enable_hashjoin', 'enable_mergejoin', 'enable_material', 'enable_memoize', 'enable_indexscan', 'enable_bitmapscan', 'enable_indexonlyscan']) await tx.execute(sql.raw(`set local ${name} = off`));
    const start = performance.now();
    expect(await listMovements(tx, { limit: 50 }, { view: 'all' })).toHaveLength(51);
    return performance.now() - start;
  });
  expect(time).toBeLessThan(goal);
});

test('the limit of a day is added up quickly, even if one person captured every expense', async () => {
  const time = await company.run(async (tx) => {
    const { rows } = await tx.execute<{ id: string }>(sql`select project_id as id from transactions where type = 'expense' limit 1`);
    const asked = { organizationId: company.id, userId: 'user', projectId: rows[0]!.id, day: '2026-12-24' };
    const start = performance.now();
    // Everything was captured today here.
    expect(await spentOn(tx, asked)).toBeGreaterThan(0);
    await spentOn(tx, { ...asked, projectId: null });
    return performance.now() - start;
  });
  // It runs inside the saving of each expense, so it has much less than a screen.
  expect(time).toBeLessThan(goal / 5);
});
