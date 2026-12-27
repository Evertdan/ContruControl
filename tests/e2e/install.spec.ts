import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

/** Chrome only sends this event when it wants, so the test sends it. */
const offer = (page: Page) => page.evaluate(() => {
  const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), { prompt: async () => { document.title = 'installing'; } });
  window.dispatchEvent(event);
  return event.defaultPrevented;
});
const sheet = (page: Page) => page.getByRole('dialog', { name: 'Instala ContruControl' });

test('the browser can install the app with its name, colors and icons', async ({ page, request }) => {
  await page.goto('/');
  const manifest = await (await request.get((await page.locator('link[rel=manifest]').getAttribute('href'))!)).json();
  expect(manifest).toMatchObject({ name: 'ContruControl', start_url: '/', display: 'standalone', background_color: '#222a32' });
  for (const { src, sizes } of manifest.icons) {
    const size = await page.evaluate(async (url) => { const image = await createImageBitmap(await (await fetch(url)).blob()); return `${image.width}x${image.height}`; }, src);
    expect(size).toBe(sizes);
  }
  expect((await request.get((await page.locator('link[rel=apple-touch-icon]').getAttribute('href'))!)).headers()['content-type']).toBe('image/png');
});

test('installing starts from the sheet', async ({ page }) => {
  await page.goto('/');
  await expect.poll(() => offer(page)).toBe(true);
  await expect(sheet(page)).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations.map((v) => v.id)).toEqual([]);
  await sheet(page).getByRole('button', { name: 'Instalar' }).click();
  await expect(page).toHaveTitle('installing');
  await expect(sheet(page)).toBeHidden();
});

test('"Ahora no" is remembered', async ({ page }) => {
  await page.goto('/');
  await expect.poll(() => offer(page)).toBe(true);
  await sheet(page).getByRole('button', { name: 'Ahora no' }).click();
  await page.reload();
  await page.waitForLoadState('networkidle');
  await expect.poll(() => offer(page)).toBe(true);
  await expect(sheet(page)).toBeHidden();
});

test('without storage the start screen still works', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(window, 'localStorage', { get: () => { throw new DOMException('blocked', 'SecurityError'); } }));
  await page.goto('/');
  await expect.poll(() => offer(page)).toBe(true);
  await sheet(page).getByRole('button', { name: 'Cerrar' }).click();
  await expect(sheet(page)).toBeHidden();
  await offer(page); // Chrome offers again after a cancelled installation
  await expect(sheet(page)).toBeHidden();
  await expect(page.getByText('Tu obra, bajo control.')).toBeVisible();
});

test('on iPhone it explains how to do it', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1' });
  const page = await context.newPage();
  await page.goto('/');
  await expect(sheet(page)).toContainText('toca Compartir y elige “Agregar a inicio”');
  await expect(sheet(page).getByRole('button', { name: 'Instalar' })).toHaveCount(0);
  await sheet(page).getByRole('button', { name: 'Entendido' }).click();
  await expect(sheet(page)).toBeHidden();
  await context.close();
});
