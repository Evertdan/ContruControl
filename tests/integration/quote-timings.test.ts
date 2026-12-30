import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { POST } from '@/app/api/quote-timings/route';
import type { Role } from '@/core/shared/permissions';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { currentIdentity } from '@/lib/server/session';
import { createCompany, signIn } from './fixtures';

vi.mock('@/lib/server/session', () => ({ currentIdentity: vi.fn(async () => null) }));

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
let company: Awaited<ReturnType<typeof createCompany>>;
const lines: string[] = [];
beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  vi.stubEnv('DATABASE_URL', url);
});
beforeEach(async () => {
  company = await createCompany(db);
  await as('manager');
  lines.length = 0;
  vi.spyOn(process.stdout, 'write').mockImplementation((text) => { lines.push(String(text)); return true; });
});
afterAll(() => db.$client.end());

const as = async (role: Role) => vi.mocked(currentIdentity).mockResolvedValue(await signIn(company, role, [company.project]));
const send = (body: object) => POST(new Request('https://app.test', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }));
const steps = [{ seconds: 12, taps: 2 }, { seconds: 20, taps: 4 }, { seconds: 45, taps: 6 }, { seconds: 15, taps: 3 }];

test('the time and the taps of each step stay in the log, with nothing of the client', async () => {
  expect((await send({ steps })).status).toBe(204);
  const [one] = lines.map((line) => JSON.parse(line)).filter(({ event }) => event === 'quote_timing');
  expect(one).toMatchObject({ quote_steps: steps, organization_id: company.id });
  expect(Object.keys(one).sort()).toEqual(['event', 'level', 'organization_id', 'quote_steps', 'request_id', 'route', 'time', 'user_id', 'version']);
});

test('only numbers are accepted, and only from who quotes', async () => {
  for (const body of [{ steps, client: 'Familia García' }, { steps: steps.slice(1) }, { steps: [{ ...steps[0], name: 'x' }, ...steps.slice(1)] }]) expect((await send(body)).status).toBe(422);
  await as('resident');
  expect((await send({ steps })).status).toBe(403);
  expect(lines.some((line) => line.includes('quote_timing') || line.includes('García'))).toBe(false);
});
