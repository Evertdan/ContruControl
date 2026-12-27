import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { recordChange, type Change } from '@/db/activity';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import type { Transaction } from '@/db/tenant';
import { createCompany, reason } from './fixtures';

const app = createDatabase(process.env.INTEGRATION_DATABASE_URL!);
beforeAll(() => applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!));
afterAll(() => app.$client.end());

type Company = Awaited<ReturnType<typeof createCompany>>;
const change = (company: Company, fields: Partial<Change> = {}): Change => ({
  organizationId: company.id, userId: 'user-1', action: 'project.update', entityType: 'project', entityId: company.project,
  projectId: company.project, summary: 'Cambió la ubicación de la obra', before: { location: 'Puebla', name: 'Casa' }, after: { location: 'Cholula', name: 'Casa' }, ...fields,
});
const move = (tx: Transaction, company: Company) => tx.execute(sql`update projects set location = 'Cholula' where organization_id = ${company.id} and id = ${company.project}`);
const saved = (company: Company) =>
  company.run(async (tx) => ({
    location: (await tx.execute(sql`select location from projects where id = ${company.project}`)).rows[0]!.location,
    audit: (await tx.execute(sql`select created_by, action, entity_type, entity_id, project_id, summary, changes from audit_log`)).rows,
    log: (await tx.execute(sql`select project_id, entity_type, entity_id, operation from change_log order by seq`)).rows,
  }));

test('a change keeps who did it, what changed and its mark for the phones', async () => {
  const company = await createCompany(app);
  await company.run(async (tx) => {
    await move(tx, company);
    await recordChange(tx, change(company));
  });
  const ids = { project_id: company.project, entity_type: 'project', entity_id: company.project };
  expect(await saved(company)).toEqual({
    location: 'Cholula',
    // Only what is different: the name stayed the same.
    audit: [{ ...ids, created_by: 'user-1', action: 'project.update', summary: 'Cambió la ubicación de la obra', changes: { location: { from: 'Puebla', to: 'Cholula' } } }],
    log: [{ ...ids, operation: 'upsert' }],
  });
});

test('the change and its record are saved together or not at all', async () => {
  const company = await createCompany(app);
  const nothing = { location: 'Puebla', audit: [], log: [] };
  const afterRecord = company.run(async (tx) => {
    await move(tx, company);
    await recordChange(tx, change(company));
    throw new Error('later step failed');
  });
  await expect(afterRecord).rejects.toThrow('later step failed');
  expect(await saved(company)).toEqual(nothing);

  const badRecord = company.run(async (tx) => {
    await move(tx, company);
    await recordChange(tx, change(company, { entityId: 'not-an-id' }));
  });
  await expect(badRecord).rejects.toThrow();
  expect(await saved(company)).toEqual(nothing);
});

test('nobody can change or delete the record, nor see the one of another company', async () => {
  const [a, b] = [await createCompany(app), await createCompany(app)];
  await a.run((tx) => recordChange(tx, change(a)));
  expect(await reason(a.run((tx) => tx.execute(sql`update audit_log set summary = 'otra cosa'`)))).toBe('IMMUTABLE_RECORD');
  expect(await reason(a.run((tx) => tx.execute(sql`delete from audit_log`)))).toBe('IMMUTABLE_RECORD');
  expect((await saved(b)).audit).toEqual([]);
  expect(await reason(b.run((tx) => recordChange(tx, change(a, { entityId: randomUUID() }))))).toMatch(/row-level security/);
});

test('a new record lists its fields, and a deletion is marked for the phones', async () => {
  const company = await createCompany(app);
  await company.run(async (tx) => {
    await recordChange(tx, change(company, { action: 'project.create', before: undefined, after: { name: 'Casa', notes: null } }));
    await recordChange(tx, change(company, { operation: 'delete', before: undefined, after: undefined }));
  });
  const { audit, log } = await saved(company);
  // Both have the time of their transaction, so audit_log has no order between them.
  expect(audit.map((row) => row.changes)).toEqual(expect.arrayContaining([{ name: { from: null, to: 'Casa' } }, {}]));
  expect(audit).toHaveLength(2);
  expect(log.map((row) => row.operation)).toEqual(['upsert', 'delete']);
});
