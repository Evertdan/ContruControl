import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const person = { profile: { name: 'Persona de Prueba' }, organization: null };
async function open(page: Page) {
  await page.route('**/api/me', (route) => route.fulfill({ json: person }));
  await page.goto('/crear-empresa');
  await page.getByLabel('Nombre de la empresa').fill('Constructora de Prueba');
}

test('a person creates the company with its logo and arrives at the start', async ({ page }) => {
  await open(page);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.locator('input[type=file]').setInputFiles({ name: 'logo.svg', mimeType: 'image/svg+xml', buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><rect width="40" height="20"/></svg>') });
  await expect(page.getByRole('img', { name: 'Logo elegido: logo.svg' })).toBeVisible();
  const [created, uploaded]: [Record<string, string>[], string[]] = [[], []];
  await page.route('**/api/organizations', (route) => { created.push(route.request().postDataJSON()); return route.fulfill({ status: 201, json: { version: 1, is_same: true } }); });
  await page.route('**/api/settings/organization/logo?*', (route) => { uploaded.push(new URL(route.request().url()).search); return route.fulfill({ json: {} }); });
  await page.getByRole('button', { name: 'Crear empresa' }).click();
  await expect(page).toHaveURL('/inicio');
  expect(created).toEqual([{ id: expect.any(String), name: 'Constructora de Prueba', rfc: '', company_type: 'Casa habitación', address: '' }]);
  expect(uploaded).toEqual([`?version=1&organization_id=${created[0]!.id}`]);
});

test('trying again sends the same company, and says what failed', async ({ page }) => {
  await open(page);
  const ids: string[] = [];
  let status = 500;
  await page.route('**/api/organizations', (route) => {
    ids.push(route.request().postDataJSON().id);
    return status === 422 ? route.fulfill({ status, json: { error: { message: 'Revisa los datos de tu empresa.', fields: { rfc: 'Revisa el RFC: 12 o 13 letras y números.' } } } }) : route.fulfill({ status, json: {} });
  });
  const problem = page.locator('.cc-alert[role=alert]');
  const send = page.getByRole('button', { name: 'Crear empresa' });
  await send.click();
  await expect(problem).toHaveText('Algo falló de nuestro lado. Inténtalo de nuevo.');
  status = 422;
  await send.click();
  await expect(problem).toHaveText('Revisa los datos de tu empresa.');
  await expect(page.getByLabel('RFC (opcional)')).toHaveAccessibleDescription(/12 o 13 letras/);
  expect(new Set(ids).size).toBe(1);
  await page.unroute('**/api/organizations');
  await page.context().setOffline(true);
  await send.click();
  await expect(problem).toHaveText('Sin conexión. Conéctate a internet e intenta de nuevo.');
  await page.context().setOffline(false);
  await page.route('**/api/organizations', (route) => route.fulfill({ status: 201, json: { version: 1, is_same: false } }));
  await send.click();
  await expect(page.getByText('ya estaba creada con los datos de tu primer intento')).toBeVisible();
});

test('a logo that is not accepted does not lose the company', async ({ page }) => {
  await open(page);
  await page.locator('input[type=file]').setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: Buffer.from('no es una imagen') });
  await page.route('**/api/organizations', (route) => route.fulfill({ status: 201, json: { version: 1, is_same: true } }));
  await page.route('**/api/settings/organization/logo?*', (route) => route.fulfill({ status: 422, json: {} }));
  await page.getByRole('button', { name: 'Crear empresa' }).click();
  await expect(page.getByText('Tu empresa quedó creada, pero el logo no se subió.')).toBeVisible();
  await page.getByRole('button', { name: 'Continuar' }).click();
  await expect(page).toHaveURL('/inicio');
});
