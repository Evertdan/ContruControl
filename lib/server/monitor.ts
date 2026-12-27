import { describeError, log, requestContext, version } from './log.ts';

let sending = 0;

/**
 * Records an unexpected error and sends it to the monitor in ERROR_MONITOR_DSN, if there is one.
 * Nobody waits for the monitor: if it is slow, the person still gets the answer at once.
 * It speaks the Sentry protocol without its library, so nothing outside this file can be sent.
 */
export function reportError(error: unknown): void {
  const { type, code, constraint, frames } = describeError(error);
  const { request_id, user_id, organization_id, route } = requestContext();
  const top = frames[0];
  log('error', 'error', { error_type: type, code, constraint, at: top && `${top.filename}:${top.lineno}` });

  const dsn = process.env.ERROR_MONITOR_DSN;
  if (!dsn || sending >= 10) return; // during a burst, the first errors are enough
  sending += 1;
  void send(dsn, {
    timestamp: Date.now() / 1000,
    platform: 'node',
    level: 'error',
    release: version,
    transaction: route,
    user: user_id ? { id: user_id } : undefined,
    tags: { organization_id, request_id, code, constraint },
    exception: { values: [{ type, stacktrace: { frames: frames.toReversed() } }] },
  }).finally(() => (sending -= 1));
}

/** Sends one alert that started or ended. False when the monitor did not receive it. */
export async function reportAlert(name: string, active: boolean): Promise<boolean> {
  log(active ? 'error' : 'info', active ? 'alert_started' : 'alert_ended', { alerts: [name] });
  const dsn = process.env.ERROR_MONITOR_DSN;
  if (!dsn) return true;
  const message = `${active ? 'Alerta' : 'Alerta resuelta'}: ${name}`;
  const level = active ? 'error' : 'info';
  return send(dsn, { timestamp: Date.now() / 1000, platform: 'node', level, release: version, message, fingerprint: [name], tags: { alert: name } });
}

async function send(dsn: string, content: Record<string, unknown>): Promise<boolean> {
  try {
    const { protocol, host, username, pathname } = new URL(dsn);
    const event_id = crypto.randomUUID().replaceAll('-', '');
    const response = await fetch(`${protocol}//${host}/api${pathname}/envelope/`, {
      method: 'POST',
      headers: { 'x-sentry-auth': `Sentry sentry_version=7, sentry_client=contrucontrol/1, sentry_key=${username}` },
      body: [{ event_id }, { type: 'event' }, { event_id, ...content }].map((part) => JSON.stringify(part)).join('\n'),
      signal: AbortSignal.timeout(2000),
    });
    if (!response.ok) log('error', 'monitor_rejected', { status: response.status });
    return response.ok;
  } catch (error) {
    const { type, code } = describeError(error);
    log('error', 'monitor_unreachable', { error_type: type, code });
    return false;
  }
}
