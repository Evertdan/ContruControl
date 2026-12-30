import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { GET } from '@/app/api/employees/[id]/payslips/route';
import type { Role } from '@/core/shared/permissions';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { currentIdentity } from '@/lib/server/session';
import { createCompany, signIn } from './fixtures';

vi.mock('@/lib/server/session', () => ({ currentIdentity: vi.fn(async () => null) }));

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  vi.stubEnv('DATABASE_URL', url);
});
afterAll(() => db.$client.end());

test('the receipts of a worker, by pages, only for who sees the payroll of their company', async () => {
  const company = await createCompany(db);
  const worker = randomUUID();
  const run = (query: ReturnType<typeof sql>) => company.run((tx) => tx.execute(query));
  const as = async (role: Role, projects: string[] = [], of = company) => vi.mocked(currentIdentity).mockResolvedValue(await signIn(of, role, projects));
  const read = async (query = '') => { const answer = await GET(new Request(`https://app.test/?${query}`), { params: Promise.resolve({ id: worker }) }); return { status: answer.status, body: await answer.json() }; };
  await run(sql`insert into employees (id, organization_id, created_by, name, kind, category, daily_wage_cents) values (${worker}, ${company.id}, 'user', 'José', 'site', 'Albañil', 40000)`);
  const slip = async (starts: string, ends: string, status: string, project: string | null) => {
    const [period, id] = [randomUUID(), randomUUID()];
    await run(sql`insert into payroll_periods (id, organization_id, created_by, project_id, starts_on, ends_on, status) values (${period}, ${company.id}, 'user', ${project}, ${starts}, ${ends}, ${status})`);
    await run(sql`insert into payroll_items (id, organization_id, created_by, period_id, employee_id, full_days, half_days, overtime_hours, gross_cents, net_cents) values (${id}, ${company.id}, 'user', ${period}, ${worker}, 1, 0, 0, 40000, 40000)`);
    return id;
  };
  const first = await slip('2026-01-05', '2026-01-12', 'closed', company.project);
  const second = await slip('2026-01-13', '2026-01-20', 'closed', null);
  await slip('2026-01-21', '2026-01-22', 'cancelled', company.project);

  await as('accountant');
  const page = await read('limit=1');
  expect(page.body.data).toEqual([{ id: second, starts_on: '2026-01-13', ends_on: '2026-01-20', net_cents: 40000, paid_on: null, is_signed: false }]);
  expect((await read(`limit=1&cursor=${page.body.next_cursor}`)).body).toMatchObject({ data: [{ id: first }], next_cursor: null });
  await as('manager', [company.project]);
  expect((await read()).body.data.map(({ id }: { id: string }) => id)).toEqual([first]);
  await as('resident', [company.project]);
  expect((await read()).status).toBe(403);
  await as('admin', [], await createCompany(db));
  expect(await read()).toMatchObject({ status: 404 });
});
