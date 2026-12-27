// Runs every minute on the server. Reads the app records from the standard input, checks that
// the app answers, and tells the monitor when an alert of guide 12 starts or ends.
// Usage: journalctl ... -o cat | node scripts/watch.mjs <state folder>
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { text } from 'node:stream/consumers';
import { queueInTrouble } from '../db/queue-health.ts';
import { availability, firing } from '../lib/server/alerts.ts';
import { log } from '../lib/server/log.ts';
import { reportAlert } from '../lib/server/monitor.ts';

const folder = process.argv[2];
if (!folder) throw new Error('Falta la carpeta de estado.');
mkdirSync(folder, { recursive: true });
const now = Date.now();
const read = (file) => (existsSync(file) ? readFileSync(file, 'utf8') : '');

const records = (await text(process.stdin)).split('\n').flatMap((line) => {
  try {
    const record = JSON.parse(line);
    return typeof record?.event === 'string' ? [record] : [];
  } catch {
    return []; // the server also prints lines that are not records
  }
});

const up = await fetch(process.env.WATCH_URL ?? 'http://127.0.0.1:3000/api/system/status', { signal: AbortSignal.timeout(5000) })
  .then((response) => response.ok)
  .catch(() => false);
const month = new Date(now).toISOString().slice(0, 7);
const file = `availability-${month}.tsv`;
const checks = read(join(folder, file)).split('\n').filter(Boolean).map((line) => line.split('\t')).map(([at, value]) => ({ at: Number(at), up: value === '1' }));
checks.push({ at: now, up });
try {
  appendFileSync(join(folder, file), `${now}\t${up ? 1 : 0}\n`);
} catch {
  log('error', 'availability_not_saved'); // a full disk must not silence the alerts
}
// With an earlier month on record, this one counts from its first minute.
const earlier = readdirSync(folder).some((name) => name.startsWith('availability-') && name < file);
const start = earlier ? Date.parse(`${month}-01T00:00:00Z`) : undefined;

const stateFile = join(folder, 'alerts.json');
const before = JSON.parse(read(stateFile) || '[]');
const queue = process.env.DATABASE_URL ? await queueInTrouble(process.env.DATABASE_URL) : false;
const active = firing(records, now, process.env.BACKUP_FAILED === '1', queue);
// Without an answer from the queue, its alert stays as it was.
if (queue === undefined && before.includes('background_tasks') && !active.includes('background_tasks')) active.push('background_tasks');
if (!up) {
  // One failed check can be a deployment; two in a row are an outage. Without service there
  // are no records, so the other alerts stay as they were instead of looking solved.
  if (checks.at(-2)?.up === false) active.push('service_down');
  for (const name of before) if (!active.includes(name) && name !== 'backup') active.push(name);
}
// What could not be delivered stays as it was, so the next minute tries again.
const notified = new Set(before);
for (const name of active) if (!before.includes(name) && (await reportAlert(name, true))) notified.add(name);
for (const name of before) if (!active.includes(name) && (await reportAlert(name, false))) notified.delete(name);
try {
  writeFileSync(`${stateFile}.new`, JSON.stringify([...notified]));
  renameSync(`${stateFile}.new`, stateFile);
} catch {
  log('error', 'alerts_not_saved'); // the notice repeats every minute, which is better than none
}

log('info', 'watch', { alerts: active, availability: Math.floor(availability(checks, now, start) * 1000) / 1000 });
