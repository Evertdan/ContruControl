/** What the alerts read from each record of lib/server/log.ts. */
export type LogRecord = { time: string; event: string; status?: number; duration_ms?: number; outcome?: string; wait_ms?: number };
export type Alert = 'errors_500' | 'slow_api' | 'sync_rejected' | 'background_tasks' | 'backup' | 'service_down';

const MINUTE = 60_000;
const share = (part: number, total: number) => (total ? part / total : 0);

/** The alerts of guide 12 that are true at this moment. scripts/watch.mjs adds service_down. */
export function firing(records: LogRecord[], now: number, backupFailed: boolean, queueInTrouble = false): Alert[] {
  const last = (event: string, minutes: number) => records.filter((r) => r.event === event && Date.parse(r.time) > now - minutes * MINUTE);

  const requests = last('request', 5);
  const durations = last('request', 10).map((r) => r.duration_ms ?? 0).sort((a, b) => a - b);
  const p95 = durations[Math.ceil(durations.length * 0.95) - 1] ?? 0;
  const operations = last('sync_operation', 60);
  const tasks = last('task', 10);

  const rules: Record<Exclude<Alert, 'service_down'>, boolean> = {
    errors_500: share(requests.filter((r) => r.status === 500).length, requests.length) > 0.01,
    slow_api: p95 > 1000,
    sync_rejected: share(operations.filter((r) => r.outcome === 'rejected').length, operations.length) > 0.05,
    background_tasks: queueInTrouble || tasks.some((r) => r.outcome === 'failed' || (r.wait_ms ?? 0) > 10 * MINUTE),
    backup: backupFailed,
  };
  return (Object.keys(rules) as (keyof typeof rules)[]).filter((name) => rules[name]);
}

/**
 * Percentage of minutes with service since `start`: the first of the month, or the first check
 * ever. A minute without a check was down.
 */
export function availability(checks: { at: number; up: boolean }[], now: number, start = checks[0]?.at): number | undefined {
  const minute = (at: number) => Math.floor(at / MINUTE);
  if (start === undefined) return undefined;
  const up = new Set(checks.filter((c) => c.up).map((c) => minute(c.at)));
  return (100 * up.size) / (minute(now) - minute(start) + 1);
}
