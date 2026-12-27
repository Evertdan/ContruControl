import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { text } from 'node:stream/consumers';

const listen = async (t, handler) => {
  const server = createServer(handler);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  return server.address().port;
};

test('an alert is sent once when it starts and once when it ends', async (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'watch-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const received = [];
  let answer = 200;
  const monitor = await listen(t, async (request, response) => {
    const { message } = JSON.parse((await text(request)).split('\n').at(-1));
    if (answer === 200) received.push(message);
    response.statusCode = answer;
    response.end();
  });
  let status = 200;
  const app = await listen(t, (request, response) => {
    response.statusCode = status;
    response.end();
  });
  const watch = async (records, env = {}) => {
    const child = spawn(process.execPath, [join(import.meta.dirname, 'watch.mjs'), folder], {
      env: { ...process.env, WATCH_URL: `http://127.0.0.1:${app}/`, ERROR_MONITOR_DSN: `http://public@127.0.0.1:${monitor}/1`, ...env },
      stdio: ['pipe', 'pipe', 'inherit'],
    });
    child.stdin.end(['> next start', 'null', ...records.map((record) => JSON.stringify(record))].join('\n'));
    const output = await text(child.stdout);
    return JSON.parse(output.trim().split('\n').at(-1));
  };
  const failed = { time: new Date().toISOString(), event: 'request', status: 500, duration_ms: 5 };

  assert.deepEqual((await watch([])).alerts, []);
  answer = 503; // a notice the monitor did not receive is sent again the next minute
  assert.deepEqual((await watch([failed])).alerts, ['errors_500']);
  answer = 200;
  await watch([failed]);
  await watch([failed]);
  assert.deepEqual(received, ['Alerta: errors_500']);
  await watch([], { BACKUP_FAILED: '1' });
  assert.deepEqual(received, ['Alerta: errors_500', 'Alerta: backup', 'Alerta resuelta: errors_500']);

  assert.equal((await watch([])).availability, 100);
  // Without an answer from the queue, its alert neither starts nor ends.
  const noQueue = { DATABASE_URL: 'postgresql://nobody@127.0.0.1:1/none' };
  assert.deepEqual((await watch([], noQueue)).alerts, []);
  const lost = { time: new Date().toISOString(), event: 'task', outcome: 'failed' };
  assert.deepEqual((await watch([lost], noQueue)).alerts, ['background_tasks']);
  assert.deepEqual((await watch([], noQueue)).alerts, ['background_tasks']);
  assert.deepEqual((await watch([])).alerts, []);

  received.length = 0;
  status = 503;
  await watch([failed]);
  assert.deepEqual(received, ['Alerta: errors_500']);
  assert.deepEqual((await watch([])).alerts, ['service_down', 'errors_500']);
  await watch([]);
  assert.deepEqual(received, ['Alerta: errors_500', 'Alerta: service_down']);
  status = 200;
  await watch([]);
  assert.deepEqual(received.slice(2).sort(), ['Alerta resuelta: errors_500', 'Alerta resuelta: service_down']);
});

test('a failed check counts as down, and a month counts from its first minute', async (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'watch-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const watch = async () => {
    const env = { ...process.env, WATCH_URL: 'http://127.0.0.1:1/', ERROR_MONITOR_DSN: '' };
    const child = spawn(process.execPath, [join(import.meta.dirname, 'watch.mjs'), folder], { env, stdio: ['ignore', 'pipe', 'inherit'] });
    return JSON.parse((await text(child.stdout)).trim().split('\n').at(-1)).availability;
  };
  assert.equal(await watch(), 0);
  // Both checks must fall in the same minute, so one that is about to end is left behind.
  const left = 60_000 - (Date.now() % 60_000);
  if (left < 5_000) await new Promise((resolve) => setTimeout(resolve, left));
  const month = readdirSync(folder).find((name) => name.startsWith('availability-'));
  writeFileSync(join(folder, month), `${Date.now()}\t1\n`);
  assert.equal(await watch(), 100);
  writeFileSync(join(folder, 'availability-2020-01.tsv'), '');
  const minutes = Math.floor((Date.now() - Date.parse(`${month.slice(13, 20)}-01T00:00:00Z`)) / 60_000) + 1;
  assert.ok(Math.abs((await watch()) - 100 / minutes) < 0.002);
});
