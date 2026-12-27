import { expect, test } from '@playwright/test';

test('anyone can read what each role can do', async ({ page }) => {
  await page.goto('/ajustes/permisos');
  const can = page.getByRole('region', { name: 'Puede', exact: true });
  const cannot = page.getByRole('region', { name: 'No puede' });
  await expect(page.getByRole('link', { name: 'Residente' })).toHaveAttribute('aria-current', 'page');
  await expect(can.getByRole('listitem').filter({ hasText: 'Registrar gastos' })).toContainText('Solo ve los suyos');
  await expect(cannot.getByText('Ver sueldos')).toBeVisible();

  await page.getByRole('link', { name: 'Contador' }).click();
  await expect(can.getByText('Cerrar la prenómina')).toBeVisible();
  await expect(cannot.getByText('Pasar lista y bitácora')).toBeVisible();

  await page.getByRole('link', { name: 'Admin' }).click();
  await expect(page).toHaveURL(/rol=admin/);
  await expect(cannot).toHaveCount(0);
});

test('the screen fits a small phone and tabs are easy to touch', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('/ajustes/permisos?rol=desconocido');
  await expect(page.getByRole('link', { name: 'Residente' })).toHaveAttribute('aria-current', 'page');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  for (const link of await page.getByRole('link').all()) expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);
});
