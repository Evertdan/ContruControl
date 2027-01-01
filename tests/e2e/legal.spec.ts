import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

for (const [path, title, last] of [['/terminos', 'Términos y condiciones de ContruControl', 'Ley y controversias'], ['/privacidad', 'Aviso de privacidad de ContruControl', 'Cambios']] as const) {
  test(`${path} is read without an account, says that it is a draft, and is printed without buttons`, async ({ page }) => {
    await page.goto('/crear-cuenta');
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(title);
    await expect(page.locator('.cc-alert')).toContainText('Es un borrador y no está vigente');
    await expect(page.getByText('Versión 1, en borrador')).toBeVisible();
    await expect(page.getByRole('heading', { level: 2 }).last()).toContainText(last);
    await expect(page.locator('main')).not.toContainText(/\[|\]|undefined/);
    expect((await new AxeBuilder({ page }).analyze()).violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`)).toEqual([]);
    await page.setViewportSize({ width: 320, height: 700 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
    await page.emulateMedia({ media: 'print' });
    await expect(page.getByRole('button', { name: 'Imprimir' })).toBeHidden();
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await page.emulateMedia({ media: 'screen' });
    await page.getByRole('button', { name: 'Regresar' }).click();
    await expect(page).toHaveURL('/crear-cuenta');
  });
}
