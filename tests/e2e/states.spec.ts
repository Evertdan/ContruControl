import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

const states = {
  vacio: ['Aún no tienes obras', 'Nueva obra', 'Ver cotizaciones'],
  error: ['No pudimos cargar tus obras', 'Reintentar', 'Ver pendientes'],
  'sin-permiso': ['No tienes acceso a esta sección', 'Volver al inicio'],
};
for (const [state, [title, ...actions]] of Object.entries(states)) {
  test(`${state} says what happened and what to do`, async ({ page }) => {
    await page.goto(`/componentes/estados/${state}`);
    await expect(page.getByRole('heading', { name: title, level: 2 })).toBeVisible();
    for (const name of actions) expect((await page.getByRole('link', { name }).boundingBox())!.height).toBeGreaterThanOrEqual(48);
    expect((await new AxeBuilder({ page }).analyze()).violations.map((v) => v.id)).toEqual([]);
    await page.setViewportSize({ width: 320, height: 640 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  });
}

test('an error is announced, and no access leads back home', async ({ page }) => {
  await page.goto('/componentes/estados/error');
  await expect(page.getByRole('alert').filter({ hasText: 'No pudimos cargar tus obras' })).toBeVisible();
  await page.goto('/componentes/estados/sin-permiso');
  await page.getByRole('link', { name: 'Volver al inicio' }).click();
  await expect(page).toHaveURL('/');
});

test('loading has the shape of the list and stays still if the system asks', async ({ page }, info) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/componentes/estados/cargando');
  const loading = page.getByRole('status', { name: 'Cargando obras' });
  await expect(loading.locator('.cc-loading__row:visible')).toHaveCount(info.project.name === 'desktop' ? 6 : 4);
  const block = loading.locator('span').first();
  await expect(block).toHaveCSS('animation-duration', '1.5s');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(block).toHaveCSS('animation-name', 'none');
});

test('a screen that breaks comes back with "Reintentar"', async ({ page }) => {
  await page.goto('/componentes/estados/fallo');
  await page.getByRole('button', { name: 'Provocar un fallo' }).click();
  await expect(page.getByRole('heading', { name: 'No pudimos cargar esta pantalla' })).toBeVisible();
  await page.getByRole('button', { name: 'Reintentar' }).click();
  await expect(page.getByRole('button', { name: 'Provocar un fallo' })).toBeVisible();
});
