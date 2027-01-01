import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { readSheet } from 'read-excel-file/universal-single-thread';
import { extractText } from 'unpdf';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { POST } from '@/app/api/exports/route';
import { makeExport } from '@/core/exports/application/export-list';
import type { Role } from '@/core/shared/permissions';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import type { Tasks } from '@/db/tasks';
import { currentIdentity } from '@/lib/server/session';
import { createCompany, signIn } from './fixtures';
import { startStorage } from './storage';

vi.mock('@/lib/server/session', () => ({ currentIdentity: vi.fn(async () => null) }));

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
let files: Awaited<ReturnType<typeof startStorage>>;
let company: Awaited<ReturnType<typeof createCompany>>;
beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  files = await startStorage();
  for (const [name, value] of Object.entries({ DATABASE_URL: url, ...files.variables })) vi.stubEnv(name, value);
});
beforeEach(async () => {
  company = await createCompany(db);
  await run(sql`update projects set contract_cents = 53125000 where id = ${company.project}`);
  await as('admin');
});
afterAll(async () => { await db.$client.end(); files?.stop(); });

const as = async (role: Role, projects = [company.project]) => vi.mocked(currentIdentity).mockResolvedValue(await signIn(company, role, projects));
const run = async (query: ReturnType<typeof sql>) => (await company.run((tx) => tx.execute(query))).rows;
const ask = (type: string, format: string, filters: object = {}) => POST(new Request('https://app.test/', { method: 'POST', body: JSON.stringify({ type, format, filters }) }));
const lines = async (type: string, filters = {}) => { const answer = await ask(type, 'csv', filters); expect(answer.status).toBe(200); return (await answer.text()).trim().split('\r\n'); };
const sheet = async (type: string, filters = {}) => readSheet(await (await ask(type, 'xlsx', filters)).arrayBuffer());
/** Asks for the PDF, lets the server draw it, and reads what it says. */
async function pdf(type: string, filters = {}) {
  expect((await ask(type, 'pdf', filters)).status).toBe(202);
  const jobs = await run(sql`select data from pgboss.job where name = 'export.pdf' and data ->> 'organizationId' = ${company.id} order by created_on desc limit 1`);
  await makeExport(jobs[0]!.data as Tasks['export.pdf']);
  const { url: place } = await (await ask(type, 'pdf', filters)).json();
  return (await extractText(new Uint8Array(await (await fetch(place)).arrayBuffer()), { mergePages: true })).text;
}
const client = (name: string) => run(sql`insert into clients (id, organization_id, created_by, name, contact_name, phone) values (${randomUUID()}, ${company.id}, 'user', ${name}, 'Ana Ruiz', '7715550102')`);
const account = (name: string, cents: number, due: string, project: string | null = company.project) => run(sql`insert into receivables (id, organization_id, created_by, debtor_name, project_id, source_type, description, due_date, subtotal_cents, tax_cents, total_cents) values (${randomUUID()}, ${company.id}, 'user', 'Familia García', ${project}, 'other', ${name}, ${due}, ${cents}, 0, ${cents})`);

test('the clients go out complete or filtered, past the first page, and a formula is only text', async () => {
  await run(sql`insert into clients (id, organization_id, created_by, name, contact_name, phone) select gen_random_uuid(), ${company.id}, 'user', 'Norte ' || lpad(n::text, 3, '0'), 'Ana', '7715550102' from generate_series(1, 205) n`);
  await client('=HYPERLINK("http://x","Ver")');
  const all = await sheet('clients');
  expect(all[0]).toEqual(['Cliente', 'Contacto', 'Teléfono', 'Activas', 'Suspendidas', 'Contratado sin IVA', 'Por cobrar']);
  expect(all).toHaveLength(1 + 207);
  expect(new Set(all.map(([name]) => name)).size).toBe(208);
  expect(all.find(([name]) => name === 'Cliente ficticio')!.slice(3)).toEqual([1, 0, 531_250, 0]);
  const filtered = await lines('clients', { q: 'hyperlink' });
  expect(filtered).toHaveLength(2);
  expect(filtered[1]).toContain(`"'=HYPERLINK(""http://x"",""Ver"")"`);
});

test('the accounts say when they are due, in the three formats', async () => {
  await account('Segundo anticipo', 60_000_00, '2999-02-15');
  await account('Finiquito', 85_000_00, '2026-01-20');
  expect(await lines('receivables')).toEqual(['\ufeffCuenta,Cliente,Obra,Vence,Total,Saldo,Estado', 'Finiquito,Familia García,Casa de prueba,2026-01-20,85000.00,85000.00,Vencida', 'Segundo anticipo,Familia García,Casa de prueba,2999-02-15,60000.00,60000.00,Al corriente'].map((line, i) => (i ? line : line.slice(1))));
  expect((await sheet('receivables', { view: 'overdue' }))[1]).toEqual(['Finiquito', 'Familia García', 'Casa de prueba', new Date('2026-01-20T00:00:00Z'), 85_000, 85_000, 'Vencida']);
  const text = await pdf('receivables');
  for (const part of ['Cuentas por cobrar', '2 cuentas', '20 ene 2026', '$85,000.00', 'Vencida', 'Saldo $145,000.00']) expect(text).toContain(part);
});

test('a report has the flow and the result of each project', async () => {
  await run(sql`insert into transactions (id, organization_id, created_by, type, folio, project_id, category, description, occurred_on, subtotal_cents, tax_cents, total_cents, payment_method, has_invoice, status) values (${randomUUID()}, ${company.id}, 'user', 'income', 'I-1', ${company.project}, 'advance', 'Anticipo', '2026-01-18', 20000000, 0, 20000000, 'transfer', false, 'approved')`);
  const january = { from: '2026-01-01', to: '2026-01-31' };
  expect((await lines('flow', january)).join('\n')).toContain('Qué se cobró\nCategoría,Importe con IVA\nAnticipo,200000.00\n\nEn qué se gastó');
  const text = await pdf('flow', january);
  for (const part of ['Flujo de enero 2026', 'Casa de prueba $531,250.00', 'incluye $200,000.00 de anticipos', 'Flujo $200,000.00']) expect(text).toContain(part);
  // Without a budget the cost, the profit and the margin stay empty.
  expect(await lines('flow', january)).toContain('Casa de prueba,531250.00,,,');
  await run(sql`insert into budget_categories (id, organization_id, created_by, project_id, name, adjustment_cents) values (${randomUUID()}, ${company.id}, 'user', ${company.project}, 'Obra', 42500000)`);
  expect(await lines('flow', january)).toContain('Casa de prueba,531250.00,425000.00,106250.00,20');
  expect(text).not.toContain('cargas sociales');
  expect((await pdf('flow', january)).replaceAll('\n', ' ')).toContain('La utilidad no incluye cargas sociales: IMSS, Infonavit, impuesto sobre nómina, aguinaldo y vacaciones. La real es menor.');
  expect(await lines('client_balances')).toEqual(['Cliente,Obras,Contratado,Cobrado,ISR retenido,Por cobrar', 'Cliente ficticio,1,616250.00,200000.00,0.00,0.00']);
});

test('the payroll marks who has days without a list, without an amount', async () => {
  const [period, jose, raul] = [randomUUID(), randomUUID(), randomUUID()];
  for (const [id, name] of [[jose, 'José Martínez'], [raul, 'Raúl Gómez']]) await run(sql`insert into employees (id, organization_id, created_by, name, kind, category, daily_wage_cents) values (${id}, ${company.id}, 'user', ${name}, 'site', 'Oficial', 40000)`);
  await run(sql`insert into payroll_periods (id, organization_id, created_by, project_id, starts_on, ends_on) values (${period}, ${company.id}, 'user', ${company.project}, '2026-01-12', '2026-01-13')`);
  await run(sql`insert into attendance (id, organization_id, created_by, employee_id, project_id, work_date, day_fraction, daily_wage_cents, overtime_hours, overtime_rate_cents) values (${randomUUID()}, ${company.id}, 'user', ${jose}, ${company.project}, '2026-01-13', 1, 40000, 2, 7500)`);
  await run(sql`insert into employee_projects (id, organization_id, created_by, employee_id, project_id, created_at) values (${randomUUID()}, ${company.id}, 'user', ${raul}, ${company.project}, '2026-01-05T18:00:00Z')`);
  // Raúl has a paid day in a list: neither his row nor the total takes it as good yet.
  await run(sql`insert into attendance (id, organization_id, created_by, employee_id, project_id, work_date, day_fraction, daily_wage_cents) values (${randomUUID()}, ${company.id}, 'user', ${raul}, ${company.project}, '2026-01-12', 1, 40000)`);
  const rows = await lines('payroll', { period_id: period });
  expect(rows.slice(1)).toEqual(['José Martínez,1,0,2,0.00,550.00,Por firmar', 'Raúl Gómez,,,,,,Incompleta']);
  const text = await pdf('payroll', { period_id: period });
  for (const part of ['Del 12 ene 2026 al 13 ene 2026', 'Faltan días sin lista: Raúl Gómez.', 'Antes de impuestos y cuotas. No sustituye la nómina timbrada (CFDI)', 'A pagar $550.00']) expect(text).toContain(part);
});

test('each role exports only the lists it can see, with what it sees in them', async () => {
  await account('De la obra', 100_00, '2026-01-20');
  await account('De la empresa', 900_00, '2026-01-20', null);
  await as('manager');
  expect(await lines('receivables')).toHaveLength(2);
  expect(await pdf('receivables')).not.toContain('De la empresa');
  await as('resident');
  for (const type of ['clients', 'receivables', 'payables', 'flow', 'client_balances', 'payroll']) for (const format of ['csv', 'pdf']) expect((await ask(type, format)).status).toBe(403);
  await as('admin');
  for (const [type, format, filters] of [['otra', 'csv', {}], ['clients', 'doc', {}], ['clients', 'csv', { limit: '1' }], ['client_balances', 'csv', { q: 'García' }], ['payroll', 'csv', { period_id: randomUUID(), q: 'José' }], ['clients', 'csv', { balance: 'x' }]] as const) expect((await ask(type, format, filters)).status).toBe(422);
  expect((await ask('payroll', 'csv', { period_id: randomUUID() })).status).toBe(404);
});
