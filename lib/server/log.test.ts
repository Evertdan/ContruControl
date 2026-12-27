import { createServer } from 'node:http';
import { notFound, redirect } from 'next/navigation';
import { afterEach, expect, test, vi } from 'vitest';
import { AppError } from '@/core/shared/errors';
import { describeError, identify } from './log.ts';
import { observed } from './observed.ts';

const request = () => new Request('http://localhost/api/quotes/secret-token?name=Juan', { method: 'POST', body: '{"amount":98765}' });

function captureLogs() {
  const lines: string[] = [];
  vi.spyOn(process.stdout, 'write').mockImplementation((line) => lines.push(String(line)) > 0);
  return lines;
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

test('every request leaves one record with its id, version, route and duration', async () => {
  const lines = captureLogs();
  const response = await observed('/api/quotes/[id]', async () => Response.json({ ok: true }, { status: 201 }))(request());
  expect(response.status).toBe(201);
  expect(lines).toHaveLength(1);
  const record = JSON.parse(lines[0]!);
  expect(record).toEqual({
    time: expect.any(String),
    level: 'info',
    event: 'request',
    request_id: response.headers.get('x-request-id'),
    version: expect.any(String),
    route: '/api/quotes/[id]',
    method: 'POST',
    status: 201,
    duration_ms: expect.any(Number),
  });
  expect(record.request_id).toMatch(/^[0-9a-f-]{36}$/);
});

test('an unexpected error reaches the monitor with user, company and version, and without personal data', async () => {
  const received: string[] = [];
  const monitor = createServer((incoming, outgoing) => {
    let body = '';
    incoming.on('data', (part) => (body += part));
    incoming.on('end', () => {
      received.push(`${incoming.url} ${incoming.headers['x-sentry-auth']}`, body);
      outgoing.end('{}');
    });
  });
  await new Promise<void>((resolve) => monitor.listen(0, '127.0.0.1', resolve));
  const { port } = monitor.address() as { port: number };
  vi.stubEnv('ERROR_MONITOR_DSN', `http://public@127.0.0.1:${port}/7`);
  const lines = captureLogs();

  const response = await observed('/api/quotes/[id]', async () => {
    identify({ user_id: 'user-1', organization_id: 'org-1' });
    throw Object.assign(new TypeError('Juan Pérez debe $98,765.00'), { code: '23505', constraint: 'quotes_folio', detail: 'Key (name)=(Juan)' });
  })(request());
  await vi.waitFor(() => expect(received).toHaveLength(2));
  monitor.close();

  expect(response.status).toBe(500);
  const { error } = await response.json();
  expect(error).toEqual({ code: 'INTERNAL', message: expect.any(String), request_id: response.headers.get('x-request-id') });
  expect(received[0]).toMatch(/^\/api\/7\/envelope\/ Sentry .*sentry_key=public/);
  const event = JSON.parse(received[1]!.trim().split('\n').at(-1)!);
  expect(event).toMatchObject({
    release: expect.any(String),
    transaction: '/api/quotes/[id]',
    user: { id: 'user-1' },
    tags: { organization_id: 'org-1', request_id: error.request_id, code: '23505', constraint: 'quotes_folio' },
    exception: { values: [{ type: 'TypeError' }] },
  });
  expect(event.exception.values[0].stacktrace.frames.at(-1).filename).toContain('log.test.ts');
  const everything = [...received, ...lines, JSON.stringify(error)].join('\n');
  for (const secret of ['Juan', 'Pérez', '98,765', '98765', 'secret-token']) expect(everything).not.toContain(secret);
});

test('nobody waits for a monitor that does not answer', async () => {
  let asked = 0;
  const silent = createServer(() => (asked += 1));
  await new Promise<void>((resolve) => silent.listen(0, '127.0.0.1', resolve));
  const { port } = silent.address() as { port: number };
  vi.stubEnv('ERROR_MONITOR_DSN', `http://public@127.0.0.1:${port}/7`);
  const lines = captureLogs();
  const started = performance.now();
  const response = await observed('/api/x', async () => {
    throw new Error('x');
  })(request());
  expect(response.status).toBe(500);
  expect(performance.now() - started).toBeLessThan(1000);
  await vi.waitFor(() => expect(lines).toHaveLength(3), 4000);
  silent.closeAllConnections();
  silent.close();
  expect(asked).toBe(1);
  expect(lines.map((line) => JSON.parse(line).event)).toEqual(['error', 'request', 'monitor_unreachable']);
  expect(JSON.parse(lines[2]!).error_type).toBe('TimeoutError');
});

test('a refusal answers with the code of the contract and is not reported', async () => {
  const lines = captureLogs();
  const response = await observed('/api/x', () => {
    throw new AppError('NOT_FOUND', 'No encontramos esta obra.', { project_id: 'No existe' });
  })(request());
  expect(response.status).toBe(404);
  const request_id = response.headers.get('x-request-id');
  expect(await response.json()).toEqual({ error: { code: 'NOT_FOUND', message: 'No encontramos esta obra.', fields: { project_id: 'No existe' }, request_id } });
  expect(lines.map((line) => JSON.parse(line).event)).toEqual(['request']);
});

test('a redirect or a missing record is an answer, not an error', async () => {
  const lines = captureLogs();
  await expect(observed('/api/x', () => redirect('/entrar'))(request())).rejects.toThrow('NEXT_REDIRECT');
  await expect(observed('/api/x', () => notFound())(request())).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK');
  expect(lines.map((line) => JSON.parse(line).event)).toEqual(['request', 'request']);
});

test('a multi-line message leaves no trace in the stack', () => {
  const error = new Error('Calle 5\n    at Juan Pérez (casa:1:2)\nfin');
  error.stack += '\n    at page (/srv/app/(obra)/page.js:3:4)';
  const { frames } = describeError(error);
  expect(frames.at(-1)!.filename).toBe('/srv/app/(obra)/page.js');
  expect(JSON.stringify(frames)).not.toContain('Juan');
  expect(frames.length).toBeGreaterThan(0);
});
