import { randomUUID } from 'node:crypto';
import { setTimeout } from 'node:timers/promises';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { createCompany, reason } from './fixtures';

const app = createDatabase(process.env.INTEGRATION_DATABASE_URL!);
let company: Awaited<ReturnType<typeof createCompany>>;
beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  company = await createCompany(app);
});
afterAll(() => app.$client.end());

const employee = (id: string, overtime = false, rate: number | null = null) =>
  sql`insert into employees (id, organization_id, created_by, name, category, daily_wage_cents, pays_overtime, overtime_rate_cents) values (${id}, ${company.id}, 'user', 'Trabajador ficticio', 'Oficial', 50000, ${overtime}, ${rate})`;

test('a worker cannot register more than one day, even from two projects at the same time', async () => {
  const { id, project, run } = company;
  const [worker, other] = [randomUUID(), randomUUID()];
  await run(async (tx) => {
    await tx.execute(employee(worker));
    await tx.execute(sql`insert into projects (id, organization_id, created_by, client_id, name, location, contract_cents, tax_rate, start_date, execution_days)
      select ${other}, organization_id, 'user', client_id, 'Otra obra', location, contract_cents, tax_rate, start_date, execution_days from projects where id = ${project}`);
  });
  const attend = (work: string, date: string, fraction: number) =>
    sql`insert into attendance (id, organization_id, created_by, employee_id, project_id, work_date, day_fraction, daily_wage_cents) values (${randomUUID()}, ${id}, 'user', ${worker}, ${work}, ${date}, ${fraction}, 50000)`;
  let second: Promise<string> | undefined;
  await run(async (tx) => {
    await tx.execute(attend(project, '2026-01-05', 1));
    second = reason(run((late) => late.execute(attend(other, '2026-01-05', 0.5))));
    // Without the lock the second one would be saved during this pause.
    await Promise.race([second, setTimeout(300)]);
  });
  expect(await second).toBe('ATTENDANCE_EXCEEDS_DAY');

  await run((tx) => tx.execute(attend(project, '2026-01-06', 0.5)));
  await run((tx) => tx.execute(attend(other, '2026-01-06', 0.5)));
  const raise = sql`update attendance set day_fraction = 1 where work_date = '2026-01-06' and project_id = ${other}`;
  expect(await reason(run((tx) => tx.execute(raise)))).toBe('ATTENDANCE_EXCEEDS_DAY');
});

test('overtime needs a rate, and neither a deduction nor VAT can be negative', async () => {
  const { id, project, run } = company;
  const [worker, period] = [randomUUID(), randomUUID()];
  await run(async (tx) => {
    await tx.execute(employee(worker, true, 5000));
    await tx.execute(sql`insert into payroll_periods (id, organization_id, created_by, project_id, starts_on, ends_on) values (${period}, ${id}, 'user', ${project}, '2026-01-05', '2026-01-11')`);
  });
  const rejected = [
    employee(randomUUID(), true),
    sql`insert into payroll_items (id, organization_id, created_by, period_id, employee_id, full_days, half_days, overtime_hours, gross_cents, deductions_cents, net_cents) values (${randomUUID()}, ${id}, 'user', ${period}, ${worker}, 1, 0, 0, 50000, -10000, 60000)`,
    sql`insert into receivables (id, organization_id, created_by, project_id, debtor_name, source_type, description, due_date, subtotal_cents, tax_cents, total_cents) values (${randomUUID()}, ${id}, 'user', ${project}, 'Cliente ficticio', 'advance', 'Anticipo', '2026-01-05', 200, -100, 100)`,
  ];
  for (const query of rejected) expect(await reason(run((tx) => tx.execute(query)))).toContain('violates check constraint');
});

test('work that hides a failed query does not report success', async () => {
  const hidden = company.run(async (tx) => {
    await tx.execute(sql`select 1 / 0`).catch(() => undefined);
    return 'saved';
  });
  await expect(hidden).rejects.toThrow();
});
