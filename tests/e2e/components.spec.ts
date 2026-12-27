import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

test.beforeEach(({ page }) => page.goto('/componentes'));

test('has no accessibility violations, contrast included', async ({ page }) => {
  expect((await new AxeBuilder({ page }).analyze()).violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`)).toEqual([]);
});

test('fields have a visible label and link and announce their error', async ({ page }) => {
  await expect(page.getByText('Nombre de la obra (obligatorio)')).toBeVisible();
  const field = page.getByLabel('Cantidad, m³');
  await expect(field).toHaveAccessibleDescription('Solo quedan 5 m³ por estimar.');
  await field.fill('4');
  await expect(field).toHaveAttribute('aria-invalid', 'false');
  await expect(page.getByText('Solo quedan 5 m³')).toHaveCount(0);
  await field.fill('6');
  await expect(page.locator('[aria-live=polite]', { hasText: 'Solo quedan 5 m³ por estimar.' })).toBeVisible();
});

test('the primary color is orange with graphite text', async ({ page }) => {
  const button = page.getByRole('button', { name: 'Guardar gasto' });
  await expect(button).toHaveCSS('background-color', 'rgb(245, 130, 32)');
  await expect(button).toHaveCSS('color', 'rgb(34, 42, 50)');
  await expect(button).toHaveCSS('font-family', /inter/i);
});

test('controls are easy to touch and nothing overflows at 320 px', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  for (const control of await page.locator('button:visible, input, select').all()) {
    expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(48);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});

test('a busy button keeps the focus and says so', async ({ page }) => {
  const button = page.getByRole('button', { name: 'Guardando' });
  await button.focus();
  await expect(button).toBeFocused();
  await expect(button).toHaveAttribute('aria-busy', 'true');
});

test('confirming keeps the focus inside, closes with Escape and reports the result', async ({ page }) => {
  const open = page.locator('main > section > .cc-stack').getByRole('button', { name: 'Cancelar pedido' });
  await open.click();
  const dialog = page.getByRole('dialog', { name: '¿Cancelar el pedido PED-0042?' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Regresar' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(open).toBeFocused();
  await open.click();
  await dialog.getByRole('button', { name: 'Cancelar pedido' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Pedido cancelado.' })).toBeVisible();
});

test('amounts align right on desktop and every value keeps its label on phones', async ({ page }, info) => {
  const total = page.getByRole('cell', { name: '$616,250.00' });
  if (info.project.name === 'desktop') await expect(total).toHaveCSS('text-align', 'end');
  else expect(await total.evaluate((cell) => getComputedStyle(cell, '::before').content)).toBe('"Total, MXN"');
});
