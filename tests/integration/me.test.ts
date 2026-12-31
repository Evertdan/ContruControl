import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { GET } from '@/app/api/me/route';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import type { Identity } from '@/core/access/application/get-auth-context';
import { createCompany, signIn } from './fixtures.ts';

const session = vi.hoisted(() => ({ current: null as Identity | null }));
vi.mock('@/lib/server/session', () => ({ currentIdentity: async () => session.current }));

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  vi.stubEnv('DATABASE_URL', url);
});
afterAll(() => db.$client.end());
const me = async () => { const answer = await GET(new Request('http://app.test/api/me')); return { status: answer.status, body: await answer.json() }; };

test('it says who entered, and in the chosen company the role, the projects and the limits', async () => {
  session.current = null;
  expect((await me()).status).toBe(401);

  const userId = randomUUID();
  await db.execute(sql`insert into user_settings (user_id, name, phone) values (${userId}, 'Persona de Prueba', '7715550100')`);
  session.current = { userId, organizationId: null };
  expect(await me()).toEqual({ status: 200, body: { user_id: userId, profile: { name: 'Persona de Prueba', email: null, phone: '7715550100' }, organization: null } });

  const company = await createCompany(db);
  session.current = await signIn(company, 'resident');
  expect((await me()).body.organization).toEqual({ id: session.current.organizationId, name: expect.any(String), role: 'resident', project_ids: [], read_only_since: null, timezone: 'America/Mexico_City', limits: { auto_approve_limit_cents: 200_000, manager_approve_limit_cents: 2_000_000 } });

  await company.run((tx) => tx.execute(sql`update team_members set status = 'revoked' where user_id = ${session.current!.userId}`));
  expect(await me()).toMatchObject({ status: 403, body: { error: { code: 'MEMBERSHIP_REVOKED' } } });
});
