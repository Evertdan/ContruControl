import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { extractText } from 'unpdf';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { POST } from '@/app/api/reports/route';
import { makeReport } from '@/core/finance/application/report-pdf';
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
beforeEach(async () => { company = await createCompany(db); await as('admin'); });
afterAll(async () => { await db.$client.end(); files?.stop(); });

const as = async (role: Role, projects = [company.project]) => vi.mocked(currentIdentity).mockResolvedValue(await signIn(company, role, projects));
const run = async (query: ReturnType<typeof sql>) => (await company.run((tx) => tx.execute(query))).rows;
const ask = async (body: unknown) => { const answer = await POST(new Request('https://app.test/', { method: 'POST', body: JSON.stringify(body) })); return { status: answer.status, body: await answer.json() }; };
const textOf = async (place: string) => (await extractText(new Uint8Array(await (await fetch(place)).arrayBuffer()), { mergePages: true })).text;
/** Asks, lets the server draw it, and reads what it says. */
async function read(body: unknown) {
  expect((await ask(body)).status).toBe(202);
  const jobs = await run(sql`select data from pgboss.job where name = 'report.pdf' and data ->> 'organizationId' = ${company.id} order by created_on desc limit 1`);
  await makeReport(jobs[0]!.data as Tasks['report.pdf']);
  const ready = await ask(body);
  expect(ready).toMatchObject({ status: 200, body: { status: 'ready' } });
  return textOf(ready.body.url);
}
const movement = (type: string, category: string, cents: number, project: string | null = company.project) => run(sql`
  insert into transactions (id, organization_id, created_by, type, folio, project_id, category, description, occurred_on, subtotal_cents, tax_cents, total_cents, payment_method, has_invoice, status)
  values (${randomUUID()}, ${company.id}, 'user', ${type}, ${randomUUID()}, ${project}, ${category}, 'Movimiento', '2026-01-18', ${cents}, 0, ${cents}, 'transfer', false, 'approved')`);
const january = { kind: 'flow', from: '2026-01-01', to: '2026-01-31' };

test('the flow of a month, by category and with the warning of the advances', async () => {
  await movement('income', 'estimate', 285_000_00);
  await movement('income', 'advance', 200_000_00);
  await movement('expense', 'materials', 165_000_00);
  await movement('expense', 'labor', 147_000_00);
  const text = await read(january);
  for (const part of ['Flujo de enero 2026', 'Todas las obras', 'Cobrado $485,000.00', 'Gastado -$312,000.00', 'Anticipo $200,000.00 41 %', 'Materiales $165,000.00 53 %', 'Mano de obra $147,000.00 47 %', 'El flujo no es utilidad: incluye $200,000.00 de anticipos', 'Flujo $173,000.00']) expect(text).toContain(part);
  await movement('expense', 'transport', 1_000_00);
  expect((await ask(january)).status).toBe(202); // it is another report now
});

test('a manager gets the money of their projects, and an empty period is a report too', async () => {
  await movement('income', 'other', 900_00, null);
  await movement('income', 'other', 100_00);
  await as('manager');
  expect(await read(january)).toContain('Cobrado $100.00');
  const text = await read({ ...january, project_id: company.project, from: '2025-01-01', to: '2025-12-31' });
  for (const part of ['Flujo de 2025', 'Casa de prueba', 'Gastado $0.00', 'Flujo $0.00']) expect(text).toContain(part);
  expect(text).not.toContain('Qué se cobró');
});

test('wrong data, a project out of reach and a resident get no report', async () => {
  for (const wrong of [{}, { kind: 'otro' }, { ...january, to: '2025-01-01' }, { ...january, extra: 1 }]) expect((await ask(wrong)).status).toBe(422);
  await as('manager', []);
  expect((await ask({ ...january, project_id: company.project })).status).toBe(404);
  await as('resident');
  expect((await ask(january)).status).toBe(403);
  expect(await run(sql`select 1 from pgboss.job where name = 'report.pdf' and data ->> 'organizationId' = ${company.id}`)).toEqual([]);
});
