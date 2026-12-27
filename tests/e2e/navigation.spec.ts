import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const open = (page: Page, role = 'admin') => page.goto(`/componentes/navegacion?rol=${role}`);
const main = (page: Page) => page.getByRole('navigation', { name: 'Principal' });
const accessible = async (page: Page) => expect((await new AxeBuilder({ page }).analyze()).violations.map((v) => v.id)).toEqual([]);

test('a phone has its bar at the thumb and a desktop on the left', async ({ page }, { project }) => {
  await open(page);
  await expect(main(page)).toHaveCount(1); // the hidden one is not announced
  const box = (await main(page).boundingBox())!;
  const { width, height } = page.viewportSize()!;
  if (project.name === 'desktop') {
    expect([box.x, box.width]).toEqual([0, 240]);
    await expect(main(page).getByRole('link')).toHaveText(['Inicio', 'Clientes', 'Cotizaciones', 'Obras', 'Finanzas', 'Personal', 'Bitácoras', 'Estimaciones', 'Proveedores', 'Pedidos', 'Inventario', 'Equipos', 'Simulador', 'Reportes', 'Ajustes']);
  } else {
    expect(Math.round(box.y + box.height)).toBe(height);
    await expect(main(page).getByRole('link')).toHaveText(['Inicio', 'Cotizar', 'Finanzas', 'Más']);
    for (const target of await main(page).locator('a, button').all()) {
      const size = (await target.boundingBox())!;
      expect(Math.min(size.width, size.height)).toBeGreaterThanOrEqual(48);
    }
    await page.setViewportSize({ width: 320, height: 640 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
    await page.setViewportSize({ width, height });
  }
  await accessible(page);
});

test('the central button offers only what a resident can capture', async ({ page }, { project }) => {
  test.skip(project.name === 'desktop', 'the central button belongs to the phone bar');
  await open(page, 'residente');
  await expect(main(page).getByRole('link')).toHaveText(['Inicio', 'Lista', 'Bitácora', 'Más']);
  await page.getByRole('button', { name: 'Registrar' }).click();
  const sheet = page.getByRole('dialog', { name: 'Registrar' });
  await expect(sheet.getByRole('link').locator('strong')).toHaveText(['Gasto', 'Pase de lista', 'Bitácora', 'Pedido']);
  await accessible(page);
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  await expect(page.getByRole('button', { name: 'Registrar' })).toBeFocused();
});

test('the account menu leads to every place of the account', async ({ page }) => {
  await open(page, 'contador');
  await page.getByRole('button', { name: 'Mi cuenta: Roberto López, Contador' }).click();
  const sheet = page.getByRole('dialog', { name: 'Mi cuenta' });
  await expect(sheet.getByRole('link').locator('strong')).toHaveText(['Mi perfil', 'Cambiar de empresa', 'Seguridad', 'Ayuda', 'Cerrar sesión']);
  await expect(sheet).toContainText('Constructora López · Contador');
  await accessible(page);
  await sheet.getByRole('button', { name: 'Cerrar' }).click();
  await expect(sheet).toBeHidden();
});
