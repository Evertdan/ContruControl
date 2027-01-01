import { randomUUID } from 'node:crypto';
import { globSync } from 'node:fs';
import { sql } from 'drizzle-orm';
import type { createDatabase } from '@/db/client';
import type { createCompany } from './fixtures';

type Database = ReturnType<typeof createDatabase>;
export type Company = Awaited<ReturnType<typeof createCompany>>;
type Handler = (request: Request, context: { params: Promise<Record<string, string>> }) => Promise<Response>;
export type Route = { name: string; method: string; handler: Handler };
/** They need no place in this company. Who has none can still create or enter another: `create-organization.test.ts` and `own-companies.test.ts` prove it. The sessions of a person are in `accounts.test.ts`, and their data in `profile.test.ts`. */
export const open = (name: string) => name === 'health' || name.startsWith('organizations') || name.startsWith('settings/security/') || name.startsWith('settings/profile') || name === 'system/status' || name === 'auth/[action]' || name === 'invitations/[token]/accept' || name.startsWith('webhooks/') || name.startsWith('public/');

/** Every handler of the API, so a new one is walked without adding it to a test. */
export async function loadRoutes(): Promise<Route[]> {
  const routes: Route[] = [];
  for (const file of globSync('app/api/**/route.ts').sort()) {
    const name = file.slice('app/api/'.length, -'/route.ts'.length);
    const handlers = (await import(/* @vite-ignore */ `../../${file}`)) as Record<string, Handler>;
    for (const method of ['GET', 'POST', 'PUT', 'PATCH', 'DELETE']) if (handlers[method]) routes.push({ name, method, handler: handlers[method] });
  }
  return routes;
}

/** A record of the company for each kind of address with an id. */
export async function fill(db: Database, company: Company): Promise<Record<string, string>> {
  const add = async (table: string, values: Record<string, unknown>) => {
    const row = Object.entries({ id: randomUUID(), organization_id: company.id, created_by: 'user', ...values });
    await company.run((tx) => tx.execute(sql`insert into ${sql.identifier(table)} (${sql.join(row.map(([name]) => sql.identifier(name)), sql`, `)}) values (${sql.join(row.map(([, value]) => sql`${value}`), sql`, `)})`));
    return row[0]![1] as string;
  };
  const device = async () => {
    const id = randomUUID(); // it is of a person, not of a company
    await db.execute(sql`insert into push_subscriptions (id, user_id, endpoint, p256dh, auth) values (${id}, 'user', ${`https://fcm.googleapis.com/${id}`}, 'x', 'x')`);
    return id;
  };
  const project_id = company.project;
  const { rows: [client] } = await company.run((tx) => tx.execute<{ id: string }>(sql`select id from clients`));
  const [amounts, day] = [{ subtotal_cents: 100_00, tax_cents: 16_00, total_cents: 116_00 }, '2026-01-20'];
  const supplier_id = await add('suppliers', { name: 'Materiales secretos' });
  const employee_id = await add('employees', { name: 'Persona secreta', category: 'Albañil', daily_wage_cents: 500_00 });
  const period_id = await add('payroll_periods', { starts_on: '2026-01-19', ends_on: '2026-01-25' });
  const location_id = await add('inventory_locations', { name: 'Bodega secreta', kind: 'warehouse' });
  const quote_id = await add('quotes', { project_name: 'Casa secreta', tax_rate: '0.16' });
  const expense = await add('transactions', { type: 'expense', project_id, category: 'materials', description: 'Gasto secreto', occurred_on: day, payment_method: 'cash', has_invoice: true, ...amounts });
  const file_id = await add('files', { storage_key: randomUUID(), original_name: 'secreto.jpg', mime_type: 'image/jpeg', size_bytes: 10, status: 'ready' });
  await add('file_links', { file_id, entity_type: 'transaction', entity_id: expense });
  const equipment = await add('equipment', { name: 'Máquina secreta', kind: 'machinery', ownership: 'owned', monthly_cost_cents: 1, monthly_hours: 160, meter_unit: 'hours', meter_value: 1, maintenance_interval: 250, project_id });
  const advance = await add('salary_advances', { employee_id, given_on: day, amount_cents: 100_00 });
  await add('transactions', { type: 'expense', category: 'labor', description: 'Adelanto secreto', occurred_on: day, payment_method: 'cash', source_type: 'salary_advance', source_id: advance, subtotal_cents: 100_00, total_cents: 100_00 });
  return {
    clients: client!.id, projects: project_id, suppliers: supplier_id, employees: employee_id, 'payroll-periods': period_id, 'inventory/locations': location_id, quotes: quote_id, transactions: expense, files: file_id, equipment,
    'payroll-items': await add('payroll_items', { period_id, employee_id, full_days: 1, half_days: 0, overtime_hours: 0, gross_cents: 500_00, net_cents: 500_00 }),
    'salary-advances': advance,
    assets: await add('assets', { name: 'Herramienta secreta', location_id }),
    concepts: await add('concepts', { name: 'Concepto secreto', category: 'Obra', unit: 'm²', cost_cents: 100 }),
    'daily-logs': await add('daily_logs', { project_id, log_date: day, weather: 'sunny' }),
    estimates: await add('estimates', { project_id, issue_date: day, due_date: day, tax_rate: '0.16' }),
    materials: await add('materials', { name: 'Material secreto', unit: 'pza' }),
    products: await add('products', { supplier_id, name: 'Producto secreto', unit: 'pza', current_price_cents: 100 }),
    'purchase-orders': await add('purchase_orders', { supplier_id, location_id }),
    payables: await add('payables', { supplier_id, due_date: day, ...amounts }),
    receivables: await add('receivables', { debtor_name: 'Deudor secreto', source_type: 'other', description: 'Cuenta secreta', due_date: day, ...amounts }),
    'quote-templates': await add('quote_templates', { name: 'Plantilla secreta' }),
    simulations: await add('cost_simulations', { name: 'Simulación secreta', price_cents: 100, target_margin: '0.25' }),
    notifications: await add('notifications', { user_id: 'user', type: 'projects', severity: 'info', title: 'Aviso secreto', dedupe_key: 'x' }),
    'push-subscriptions': await device(),
    'settings/team/members': await add('team_members', { email: 'miembro@secreto.test', role: 'resident', status: 'active' }),
    'settings/team/invitations': await add('team_members', { email: 'invitada@secreto.test', role: 'resident', invitation_hash: randomUUID() }),
  };
}

/** What some lists need to answer. */
export const queries: Record<string, string> = { attendance: 'date=2026-01-20', search: 'q=Obra', 'reports/flow': 'period=year' };
export const kindOf = (name: string) => name.split('/[')[0]!;
/** What anybody could send: enough for many routes to look for the record. */
const body = { version: 1, reason: 'Prueba de acceso', name: 'Otro nombre', description: 'Otra descripción' };
export async function call({ name, method, handler }: Route, id: string, query = 'version=1') {
  const params = Object.fromEntries([...name.matchAll(/\[(\w+)\]/g)].map(([, key], index) => [key, index === 0 ? id : randomUUID()]));
  const answer = await handler(new Request(`https://app.test/?${query}`, { method, ...(method !== 'GET' && { body: JSON.stringify({ id: randomUUID(), ...body }) }) }), { params: Promise.resolve(params) });
  return { status: answer.status, text: await answer.text() };
}
export const label = ({ name, method }: Route) => `${method} ${name}`;
export const isById = ({ name }: Route) => name.includes('[') && !open(name);
