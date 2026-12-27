import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { getAuthContext } from '@/core/access/application/get-auth-context';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { createCompany } from './fixtures';

const app = createDatabase(process.env.INTEGRATION_DATABASE_URL!);
beforeAll(() => applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!));
afterAll(() => app.$client.end());

type Company = Awaited<ReturnType<typeof createCompany>>;
async function join(company: Company, userId: string, role: string, status = 'active') {
  const member = randomUUID();
  await company.run((tx) => tx.execute(sql`insert into team_members (id, organization_id, created_by, user_id, email, role, status) values (${member}, ${company.id}, 'user', ${userId}, ${`${member}@example.com`}, ${role}, ${status})`));
  return member;
}
const assign = (company: Company, member: string, removed: string | null = null) =>
  company.run((tx) => tx.execute(sql`insert into project_members (id, organization_id, created_by, project_id, team_member_id, removed_at) values (${randomUUID()}, ${company.id}, 'user', ${company.project}, ${member}, ${removed})`));
// createCompany uses the company id as its Clerk id.
const context = (userId: string, company: Company | null) => getAuthContext({ userId, clerkOrganizationId: company?.id ?? null }, app);

test('gives the role and the current projects of the active company', async () => {
  const company = await createCompany(app);
  const user = randomUUID();
  const member = await join(company, user, 'resident');
  expect(await context(user, company)).toEqual({ userId: user, organizationId: company.id, memberId: member, role: 'resident', projectIds: [] });
  await assign(company, member);
  expect((await context(user, company)).projectIds).toEqual([company.project]);
});

test('a project the person left is no longer theirs', async () => {
  const company = await createCompany(app);
  const user = randomUUID();
  await assign(company, await join(company, user, 'manager'), '2026-01-05');
  expect((await context(user, company)).projectIds).toEqual([]);
});

test('the same person has a different role in each company', async () => {
  const [a, b] = [await createCompany(app), await createCompany(app)];
  const user = randomUUID();
  await join(a, user, 'admin');
  await join(b, user, 'accountant');
  expect((await context(user, a)).role).toBe('admin');
  expect((await context(user, b)).role).toBe('accountant');
});

test('refuses without session, without company and without an active membership', async () => {
  const company = await createCompany(app);
  const other = await createCompany(app);
  const [revoked, pending, stranger] = [randomUUID(), randomUUID(), randomUUID()];
  await join(company, revoked, 'admin', 'revoked');
  await join(company, pending, 'admin', 'pending');
  await join(other, stranger, 'admin');
  await expect(getAuthContext(null, app)).rejects.toMatchObject({ code: 'UNAUTHENTICATED', status: 401 });
  await expect(context(stranger, null)).rejects.toMatchObject({ code: 'NO_ACTIVE_ORGANIZATION', status: 409 });
  await expect(getAuthContext({ userId: stranger, clerkOrganizationId: 'org_unknown' }, app)).rejects.toMatchObject({ code: 'NO_ACTIVE_ORGANIZATION' });
  await expect(context(revoked, company)).rejects.toMatchObject({ code: 'MEMBERSHIP_REVOKED', status: 403 });
  await expect(context(pending, company)).rejects.toMatchObject({ code: 'FORBIDDEN', status: 403 });
  await expect(context(stranger, company)).rejects.toMatchObject({ code: 'FORBIDDEN', status: 403 });
});
