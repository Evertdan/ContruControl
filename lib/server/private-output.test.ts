import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { createDatabase } from '@/db/client';
import { withContext } from './log.ts';
import { hideErrorData } from './private-output.ts';

const personal = ['Juan', '98,765', 'secret-token', 'Failed query'];
const failure = () =>
  Object.assign(new TypeError('Juan Pérez debe $98,765.00\nsecret-token'), {
    cause: Object.assign(new Error('Failed query: params: Juan'), { code: '23505', constraint: 'quotes_folio', detail: 'Key (name)=(Juan)', where: 'secret-token' }),
    params: ['Juan', 'secret-token'],
  });

let printed: unknown[][];
let restore: () => void;
beforeEach(() => {
  printed = [];
  vi.spyOn(console, 'error').mockImplementation((...args) => void printed.push(args));
  restore = hideErrorData();
});
afterEach(() => {
  restore();
  vi.restoreAllMocks();
});
const output = () => printed.map((args) => args.map(String).join(' ')).join('\n');

test('an error is printed with its name, code and place, and without what it quotes', () => {
  withContext({ request_id: 'request-1' }, () => console.error('\x1b[31m⨯\x1b[39m', failure()));
  expect(printed).toHaveLength(1);
  expect(printed[0]!.every((part) => typeof part === 'string')).toBe(true);
  expect(output()).toMatch(/⨯.* TypeError 23505 quotes_folio request-1\n {4}at .*private-output\.test\.ts:\d+:\d+/);
  for (const secret of personal) expect(output()).not.toContain(secret);
});

test('an error that would stop the process is still seen, also when it is not an Error', () => {
  console.error('⨯', 'uncaughtException: ', failure());
  console.error('⨯', 'unhandledRejection:', 'Juan secret-token');
  console.error('⨯', 'unhandledRejection:', { name: 'Juan' });
  console.error('⨯ Juan debe $98,765');
  console.error(failure());
  (process as NodeJS.EventEmitter).emit('uncaughtExceptionMonitor', 'Juan secret-token');
  console.error('Juan secret-token');
  expect(printed).toHaveLength(6);
  const [first, second, third, fourth, fifth, sixth] = printed.map((args) => args.join(' '));
  expect(first).toContain('uncaughtException:  TypeError 23505');
  expect(second).toBe('⨯ unhandledRejection: (string withheld)');
  expect(third).toBe('⨯ unhandledRejection: (object withheld)');
  expect(fourth).toBe('⨯ (string withheld)');
  expect(fifth).toMatch(/^TypeError 23505/);
  expect(sixth).toBe('(string withheld)');
  for (const secret of personal) expect(output()).not.toContain(secret);
});

test('any other output stays as it was', () => {
  console.error('Variables de entorno faltantes: APP_URL', 3);
  expect(printed).toEqual([['Variables de entorno faltantes: APP_URL', 3]]);
});

test('an idle connection that drops leaves a record of ours, without its message', () => {
  const lines: string[] = [];
  vi.spyOn(process.stdout, 'write').mockImplementation((line) => lines.push(String(line)) > 0);
  createDatabase('postgresql://a:b@127.0.0.1:1/x').$client.emit('error', failure(), {} as never);
  expect(lines.map((line) => JSON.parse(line))).toEqual([expect.objectContaining({ event: 'error', error_type: 'TypeError', code: '23505' })]);
  for (const secret of personal) expect(lines.join() + output()).not.toContain(secret);
});
