import { createHmac, timingSafeEqual } from 'node:crypto';

/** Seconds that a notice is good for. The provider signs again each time that it sends one. */
const tolerance = 300;
const digest = (seconds: string, body: Uint8Array | string, secret: string) => createHmac('sha256', secret).update(`${seconds}.`).update(body).digest();

/** The header `Stripe-Signature`: `t=<seconds>,v1=<signature>`, with more entries that do not count. */
export function verifySignature(body: Uint8Array, header: string | null, secret: string, now: Date): boolean {
  const entries = (header ?? '').split(',').map((entry) => entry.split('='));
  const seconds = entries.find(([name]) => name === 't')?.[1] ?? '';
  if (!/^\d{1,12}$/.test(seconds) || Math.abs(now.getTime() / 1000 - Number(seconds)) > tolerance) return false;
  const expected = digest(seconds, body, secret);
  return entries.some(([name, value = '']) => name === 'v1' && /^[0-9a-f]{64}$/.test(value) && timingSafeEqual(Buffer.from(value, 'hex'), expected));
}

/** What the provider would send. For the tests. */
export function signNotice(body: string, secret: string, now: Date): string {
  const seconds = String(Math.floor(now.getTime() / 1000));
  return `t=${seconds},v1=${digest(seconds, body, secret).toString('hex')}`;
}
