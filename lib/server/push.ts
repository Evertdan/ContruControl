import { sendNotification } from 'web-push';
import { reportError } from './monitor';

export type Device = { endpoint: string; p256dh: string; auth: string };
export type PushMessage = { id: string; title: string; body: string };
/** `gone` means that this browser will never receive anything again, and `refused`, that trying again would give the same. */
export type SendPush = (device: Device, message: PushMessage) => Promise<'sent' | 'gone' | 'refused'>;

/** The services of the browsers. The address comes from the phone, and the server must not call any other. */
const services = /^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)$/;
export function isPushAddress(address: string): boolean {
  const url = URL.parse(address);
  return url?.protocol === 'https:' && url.port === '' && url.username === '' && url.password === '' && services.test(url.hostname);
}

/** What a browser needs to accept notices, once both keys exist. */
export const pushKey = (): string | null => (process.env.VAPID_PRIVATE_KEY && process.env['NEXT_PUBLIC_VAPID_PUBLIC_KEY']) || null;

const DAY = 86_400;
/** Nothing until the keys exist: the rest of the app works without them. */
export function pushSender(): SendPush | undefined {
  const { NEXT_PUBLIC_VAPID_PUBLIC_KEY: publicKey, VAPID_PRIVATE_KEY: privateKey, APP_URL: subject } = process.env;
  if (!publicKey || !privateKey) return undefined;
  return async ({ endpoint, p256dh, auth }, message) => {
    try {
      // With the same topic, one sent again replaces the first while the phone is off.
      await sendNotification({ endpoint, keys: { p256dh, auth } }, JSON.stringify(message), { vapidDetails: { subject: subject!, publicKey, privateKey }, TTL: DAY, urgency: 'high', timeout: 10_000, topic: message.id.replaceAll('-', '') });
      return 'sent';
    } catch (error) {
      const { statusCode: status, code, name } = error as { statusCode?: number; code?: string; name?: string };
      if (status === 404 || status === 410) return 'gone';
      // The original names the phone.
      const failure = new Error(status ? `The push service answered ${status}` : `The push was not sent: ${code ?? name}`);
      if (!status || status >= 500 || status === 408 || status === 429) throw failure;
      reportError(failure);
      return 'refused';
    }
  };
}
