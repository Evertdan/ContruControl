import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { extractText } from 'unpdf';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { GET as PDF } from '@/app/api/estimates/[id]/pdf/route';
import { makeEstimatePdf } from '@/core/estimates/application/estimate-pdf';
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
let id: string;
beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  files = await startStorage();
  for (const [name, value] of Object.entries({ DATABASE_URL: url, ...files.variables })) vi.stubEnv(name, value);
});
beforeEach(async () => {
  company = await createCompany(db);
  id = randomUUID();
  const [category, item] = [randomUUID(), randomUUID()];
  await run(sql`insert into budget_categories (id, organization_id, created_by, project_id, name) values (${category}, ${company.id}, 'user', ${company.project}, 'Obra negra')`);
  await run(sql`insert into budget_items (id, organization_id, created_by, project_id, budget_category_id, name, unit, quantity, unit_cost_cents, unit_price_cents, total_cost_cents, total_price_cents) values (${item}, ${company.id}, 'user', ${company.project}, ${category}, 'Muros', 'm²', 120, 100, 12500, 12000, 1500000)`);
  await run(sql`insert into estimates (id, organization_id, created_by, project_id, folio, status, issue_date, due_date, subtotal_cents, tax_rate, tax_cents, total_cents) values (${id}, ${company.id}, 'user', ${company.project}, 'EST-2026-001', 'sent', '2026-01-22', '2026-01-29', 1200000, 0.16, 192000, 1392000)`);
  await run(sql`insert into estimate_items (id, organization_id, created_by, estimate_id, budget_item_id, quantity, unit_price_cents, total_cents) values (gen_random_uuid(), ${company.id}, 'user', ${id}, ${item}, 96, 12500, 1200000)`);
  await as('manager');
});
afterAll(async () => {
  await db.$client.end();
  files?.stop();
});

const as = async (role: Role, projects = [company.project]) => vi.mocked(currentIdentity).mockResolvedValue(await signIn(company, role, projects));
const run = async (query: ReturnType<typeof sql>) => (await company.run((tx) => tx.execute(query))).rows;
const ask = async () => { const answer = await PDF(new Request('https://app.test/'), { params: Promise.resolve({ id }) }); return { status: answer.status, url: answer.status === 200 ? ((await answer.json()).url as string) : '' }; };
const make = () => makeEstimatePdf({ organizationId: company.id, estimateId: id });
const textOf = async (place: string) => (await extractText(new Uint8Array(await (await fetch(place)).arrayBuffer()), { mergePages: true })).text;

test('the PDF is drawn once and again only when something of it changes', async () => {
  expect((await ask()).status).toBe(202);
  expect((await db.execute(sql`select data from pgboss.job where name = 'estimate.pdf' and data->>'estimateId' = ${id}`)).rows).toEqual([{ data: { organizationId: company.id, estimateId: id } }]);
  await make();
  const text = await textOf((await ask()).url);
  for (const part of ['EST-2026-001', 'Casa de prueba', 'Muros', '80 %', '96 m²', '$13,920.00']) expect(text).toContain(part);
  await run(sql`update estimates set notes = 'Avance de enero' where id = ${id}`);
  expect((await ask()).status).toBe(202);
});

test('only who sees the amounts of that project gets the PDF', async () => {
  await as('resident');
  expect((await ask()).status).toBe(403);
  await as('manager', []);
  expect((await ask()).status).toBe(404);
  await as('accountant');
  expect((await ask()).status).toBe(202);
});
