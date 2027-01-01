import { beforeEach, expect, test, vi } from 'vitest';
import { POST as access } from '@/app/api/auth/[action]/route';
import { POST as exportList } from '@/app/api/exports/route';
import { GET as clients } from '@/app/api/reports/clients/route';
import { GET as flow } from '@/app/api/reports/flow/route';
import { POST as report } from '@/app/api/reports/route';
import { GET as search } from '@/app/api/search/route';
import { GET as status } from '@/app/api/system/status/route';
import { signIn } from '@/core/access/application/accounts';
import { getAuthContext } from '@/core/access/application/get-auth-context';
import { searchAll } from '@/core/search/application/search';
import { checkSystem } from '@/core/system/application/check-system';

vi.mock('@/lib/server/session', () => ({ currentIdentity: vi.fn() }));
vi.mock('@/core/access/application/get-auth-context', () => ({ getAuthContext: vi.fn() }));
vi.mock('@/core/access/application/accounts', () => ({ signIn: vi.fn(async () => ({ next: 'home', cookies: new Headers() })), signOut: vi.fn(async () => new Headers()) }));
vi.mock('@/core/exports/application/export-list', () => ({ exportList: vi.fn(async () => ({ url: undefined })) }));
vi.mock('@/core/finance/application/report-pdf', () => ({ getReport: vi.fn() }));
vi.mock('@/core/finance/application/reports', () => ({ getClientsReport: vi.fn(async () => ({})), getFlowReport: vi.fn(async () => ({})) }));
vi.mock('@/core/search/application/search', () => ({ searchAll: vi.fn(async () => ({})) }));
vi.mock('@/core/system/application/check-system', () => ({ checkSystem: vi.fn(async () => ({ state: 'ok', checked_at: 'now' })) }));
vi.spyOn(console, 'log').mockImplementation(() => {});

const as = (userId: string) => vi.mocked(getAuthContext).mockResolvedValue({ userId, organizationId: 'o', memberId: 'm', role: 'admin', projectIds: [] });
const post = (body = '{}') => new Request('https://app.test/', { method: 'POST', body });
beforeEach(() => { vi.clearAllMocks(); vi.useRealTimers(); });

test('each person has a generous limit in what costs most, and is told to wait', async () => {
  const routes = { exports: () => exportList(post()), reports: () => report(post()), flow: () => flow(new Request('https://app.test/')), clients: () => clients(new Request('https://app.test/')), search: () => search(new Request('https://app.test/?q=Obra')) };
  as('one');
  for (const [name, ask] of Object.entries(routes)) {
    const answers: number[] = [];
    // Waiting for twenty PDFs asks this many times.
    for (let time = 0; time < 300; time += 1) answers.push((await ask()).status);
    expect(answers.filter((one) => one > 299), name).toEqual([]);
    const refused = await ask();
    expect([refused.status, refused.headers.get('retry-after')], name).toEqual([429, '600']);
    expect((await refused.json()).error, name).toMatchObject({ code: 'RATE_LIMITED', message: expect.stringContaining('Continúa en unos minutos') });
  }
  expect(searchAll).toHaveBeenCalledTimes(300);
  as('two');
  for (const [name, ask] of Object.entries(routes)) expect((await ask()).status, name).toBeLessThan(300);
});

test('the public status asks the database once every five seconds, however many ask', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  const ask = () => status(new Request('https://app.test/'));
  expect((await Promise.all([ask(), ask(), ask()])).map((one) => one.status)).toEqual([200, 200, 200]);
  expect(checkSystem).toHaveBeenCalledTimes(1);
  vi.mocked(checkSystem).mockResolvedValue({ state: 'down', checked_at: 'later' });
  vi.setSystemTime(Date.now() + 5000);
  expect([(await ask()).status, (await ask()).status]).toEqual([503, 503]);
  expect(checkSystem).toHaveBeenCalledTimes(2);
});

const enter = (action: string, body: string, address: string) => access(new Request('https://app.test/', { method: 'POST', body, headers: { origin: 'https://app.test', 'x-forwarded-for': address } }), { params: Promise.resolve({ action }) });

test('rubbish from an address does not stop who enters from the same one, and nothing long is read', async () => {
  for (let time = 0; time < 400; time += 1) expect((await enter('sign-in', 'not json', '203.0.113.1')).status).toBe(400);
  expect((await enter('sign-in', JSON.stringify({ email: 'a'.repeat(8 * 1024) }), '203.0.113.1')).status).toBe(400);
  expect(signIn).not.toHaveBeenCalled();
  expect((await enter('sign-in', '{}', '203.0.113.1')).status).toBe(200);
});
