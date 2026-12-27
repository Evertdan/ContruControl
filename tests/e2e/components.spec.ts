import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

test.beforeEach(({ page }) => page.goto('/componentes'));

test('has no accessibility violations, contrast included', async ({ page }) => {
  expect((await new AxeBuilder({ page }).analyze()).violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`)).toEqual([]);
});

test('the primary color is orange with graphite text', async ({ page }) => {
  const button = page.getByRole('button', { name: 'Guardar gasto' });
  await expect(button).toHaveCSS('background-color', 'rgb(245, 130, 32)');
  await expect(button).toHaveCSS('color', 'rgb(34, 42, 50)');
  await expect(button).toHaveCSS('font-family', /inter/i);
});

test('controls are easy to touch and nothing overflows at 320 px', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  for (const control of await page.locator('button, input, select').all()) {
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
