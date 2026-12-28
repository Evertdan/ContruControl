import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

/** A browser whose push service answers at once: the real one needs a network that the tests do not have. */
async function fakePush(page: Page, permission: 'granted' | 'denied') {
  await page.addInitScript((answer) => {
    let device: object | null = null;
    const pushManager = {
      getSubscription: async () => device,
      subscribe: async () => (device = { toJSON: () => ({ endpoint: 'https://fcm.googleapis.com/fcm/send/one', keys: { p256dh: 'p', auth: 'a' } }), unsubscribe: async () => { device = null; return true; } }),
    };
    const worker = { pushManager, active: null };
    Object.defineProperty(navigator, 'serviceWorker', { value: { ready: Promise.resolve(worker), getRegistration: async () => worker, register: async () => worker } });
    Object.defineProperty(Notification, 'permission', { get: () => answer });
    Notification.requestPermission = async () => answer as NotificationPermission;
  }, permission);
}

async function open(page: Page, push_key: string | null = 'key') {
  const server = { sent: [] as { path: string; body: unknown }[], refuse: false };
  await page.route('**/api/me', (route) => route.fulfill({ json: { user_id: 'ana', profile: { name: 'Ana' }, organization: { id: 'a', name: 'Constructora de Prueba', role: 'resident', project_ids: [], limits: {} } } }));
  await page.route(/\/api\/(settings\/notifications|push-subscriptions)/, (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { types: ['receivables', 'stock'], push: true, email: true, push_key } });
    if (server.refuse) return route.fulfill({ status: 500, json: { error: { code: 'INTERNAL', message: 'Algo falló de nuestro lado. Inténtalo de nuevo.' } } });
    server.sent.push({ path: new URL(route.request().url()).pathname, body: route.request().postDataJSON() });
    return route.fulfill({ json: {} });
  });
  await page.goto('/ajustes/avisos');
  return server;
}

test('each kind of notice is chosen with a touch, and one that is not saved goes back', async ({ page }) => {
  await fakePush(page, 'granted');
  const server = await open(page);
  await expect(page.getByLabel('Cobros por vencer')).toBeChecked();
  await expect(page.getByLabel(/^Fallas de equipo/)).not.toBeChecked();
  expect((await new AxeBuilder({ page }).analyze()).violations.map(({ id }) => id)).toEqual([]);
  await page.getByLabel('Material por acabarse').click();
  await expect.poll(() => server.sent).toEqual([{ path: '/api/settings/notifications', body: { types: ['receivables'] } }]);
  await page.getByLabel('Por correo').click();
  await expect.poll(() => server.sent.at(-1)).toEqual({ path: '/api/settings/notifications', body: { email: false } });
  await expect(page.getByLabel('Por correo')).not.toBeChecked();
  server.refuse = true;
  await page.getByLabel('Cobros por vencer').click();
  await expect(page.getByText('Algo falló de nuestro lado. Inténtalo de nuevo.')).toBeVisible();
  await expect(page.getByLabel('Cobros por vencer')).toBeChecked();
});

test('this device starts and stops receiving them', async ({ page }) => {
  await fakePush(page, 'granted');
  const server = await open(page);
  await page.getByRole('button', { name: 'Avisarme en este dispositivo' }).click();
  await expect(page.getByText('Este dispositivo te avisa, aunque la app esté cerrada.')).toBeVisible();
  expect(server.sent).toEqual([
    { path: '/api/push-subscriptions', body: { endpoint: 'https://fcm.googleapis.com/fcm/send/one', keys: { p256dh: 'p', auth: 'a' } } },
    { path: '/api/settings/notifications', body: { push: true } },
  ]);
  await page.getByRole('button', { name: 'Dejar de avisar aquí' }).click();
  await expect(page.getByRole('button', { name: 'Avisarme en este dispositivo' })).toBeVisible();
});

test('it says why a device cannot receive them', async ({ page }) => {
  await fakePush(page, 'denied');
  await open(page);
  await page.getByRole('button', { name: 'Avisarme en este dispositivo' }).click();
  await expect(page.getByText(/tiene bloqueados los avisos/)).toBeVisible();
  await open(page, null);
  await expect(page.getByText('Los avisos en el teléfono todavía no están disponibles.')).toBeVisible();
});
