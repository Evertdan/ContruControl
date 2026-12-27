import { sendNotification } from 'web-push';
import { afterEach, expect, test, vi } from 'vitest';
import { isPushAddress, pushSender } from './push';

vi.mock('web-push', () => ({ sendNotification: vi.fn() }));
vi.mock('./monitor', () => ({ reportError: vi.fn() }));
afterEach(() => { vi.unstubAllEnvs(); });

test('the server only calls the services of the browsers', () => {
  expect(['https://fcm.googleapis.com/fcm/send/a:b', 'https://updates.push.services.mozilla.com/wpush/v2/a', 'https://web.push.apple.com/a', 'https://wns2-by3p.notify.windows.com/w/?token=a'].map(isPushAddress)).toEqual([true, true, true, true]);
  expect(['http://fcm.googleapis.com/a', 'https://fcm.googleapis.com:8443/a', 'https://localhost/a', 'https://10.0.0.1/a', 'https://fcm.googleapis.com.evil.test/a', 'https://user:x@fcm.googleapis.com/a', 'otro'].some(isPushAddress)).toBe(false);
});

test('each answer of the service says whether to forget the phone, to stop or to try again', async () => {
  vi.stubEnv('VAPID_PRIVATE_KEY', '');
  expect(pushSender()).toBeUndefined();
  for (const [name, value] of Object.entries({ NEXT_PUBLIC_VAPID_PUBLIC_KEY: 'public', VAPID_PRIVATE_KEY: 'private', APP_URL: 'https://app.test' })) vi.stubEnv(name, value);
  const id = '0190a1b2-0000-7000-8000-000000000001';
  const send = () => pushSender()!({ endpoint: 'https://fcm.googleapis.com/secret', p256dh: 'p', auth: 'a' }, { id, title: 'Cobro vencido', body: '' });
  expect(await send()).toBe('sent');
  expect(vi.mocked(sendNotification).mock.lastCall).toMatchObject([{ keys: { p256dh: 'p', auth: 'a' } }, JSON.stringify({ id, title: 'Cobro vencido', body: '' }), { vapidDetails: { subject: 'https://app.test' }, topic: '0190a1b2000070008000000000000001' }]);
  const failing = (error: object) => vi.mocked(sendNotification).mockRejectedValueOnce(Object.assign(new Error('https://fcm.googleapis.com/secret'), error));
  for (const [statusCode, result] of [[404, 'gone'], [410, 'gone'], [400, 'refused'], [403, 'refused']] as const) { failing({ statusCode }); expect(await send()).toBe(result); }
  for (const [error, text] of [[{ statusCode: 503 }, 'answered 503'], [{ statusCode: 429 }, 'answered 429'], [{ code: 'ETIMEDOUT' }, 'not sent: ETIMEDOUT']] as const) { failing(error); await expect(send()).rejects.toThrow(text); }
});
