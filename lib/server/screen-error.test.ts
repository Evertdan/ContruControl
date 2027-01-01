import { createHmac } from 'node:crypto';
import { createServer, type Server, type Socket } from 'node:net';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { onRequestError } from '@/instrumentation';

const secret = 'x'.repeat(32);
/** A cookie that the library accepts as its own, so it goes on to read the base. */
const signed = `cc.session_token=${encodeURIComponent(`key-of-the-session.${createHmac('sha256', secret).update('key-of-the-session').digest('base64')}`)}`;
const failure = () => new TypeError('Juan Pérez debe $98,765.00');
const fail = (cookie?: string) =>
  onRequestError(failure(), { path: '/cotizacion/secret-token?name=Juan', method: 'GET', headers: { cookie, 'x-forwarded-for': '203.0.113.7' } }, { routerKind: 'App Router', routePath: '/cotizacion/[token]', routeType: 'render', revalidateReason: undefined });

let lines: string[];
let asked: number;
let open: Socket[];
let base: Server;
/** A base that accepts the connection and then does what `answer` says. */
async function startBase(answer: (socket: Socket) => void) {
  base = createServer((socket) => { asked += 1; open.push(socket); socket.on('error', () => {}); answer(socket); });
  await new Promise<void>((resolve) => base.listen(0, '127.0.0.1', resolve));
  vi.stubEnv('DATABASE_URL', `postgresql://cc_app:local@127.0.0.1:${(base.address() as { port: number }).port}/none`);
}

beforeEach(() => {
  [lines, asked, open] = [[], 0, []];
  vi.resetModules(); // each test opens its own connections
  for (const [name, value] of Object.entries({ NEXT_RUNTIME: 'nodejs', APP_URL: 'http://localhost', BETTER_AUTH_SECRET: secret })) vi.stubEnv(name, value);
  vi.spyOn(process.stdout, 'write').mockImplementation((line) => lines.push(String(line)) > 0);
});
afterEach(() => {
  open.forEach((socket) => socket.destroy());
  base.close();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

function expectOneAnonymous() {
  expect(lines).toHaveLength(1);
  const record = JSON.parse(lines[0]!);
  expect(record).toMatchObject({ event: 'error', error_type: 'TypeError', route: '/cotizacion/[token]', version: expect.any(String), request_id: expect.any(String) });
  expect(record).not.toHaveProperty('user_id');
  expect(record).not.toHaveProperty('organization_id');
  for (const personal of ['Juan', '98,765', 'secret-token', 'key-of-the-session', '203.0.113.7']) expect(lines[0]).not.toContain(personal);
}

test('without a session the error of a screen is reported without a person, and the base is not asked', async () => {
  await startBase((socket) => socket.destroy());
  await fail();
  await vi.waitFor(() => expectOneAnonymous());
  expect(asked).toBe(0);
  lines = [];
  await fail('cc.session_token=forged.signature');
  await vi.waitFor(() => expectOneAnonymous());
});

test('when the base fails, the error is still reported, once', async () => {
  await startBase((socket) => socket.destroy());
  await fail(signed);
  await vi.waitFor(() => expect(asked).toBe(1), 5000);
  await new Promise((done) => setTimeout(done, 300));
  expectOneAnonymous();
});

test('a base that does not answer delays neither the screen nor the report', async () => {
  await startBase(() => {});
  await fail(); // loads the modules
  await vi.waitFor(() => expect(lines).toHaveLength(1), 5000);
  lines = [];
  const started = performance.now();
  await Promise.all(Array.from({ length: 10 }, () => fail(signed)));
  expect(performance.now() - started).toBeLessThan(500);
  await vi.waitFor(() => expect(lines).toHaveLength(10), 4500);
  await new Promise((done) => setTimeout(done, 500)); // the connection has given up by now
  expect(lines).toHaveLength(10);
});
