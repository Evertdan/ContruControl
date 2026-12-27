import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

test('a person edits their data and their photo', async ({ page }) => {
  let own = { name: 'Luis Hernández', phone: '7715550100', email: 'luis@ejemplo.test', has_photo: false };
  await page.route('**/api/me', (route) => route.fulfill({ json: { profile: { name: own.name }, organization: { id: 'a', name: 'Constructora de Prueba', role: 'resident', project_ids: [], limits: {} } } }));
  let isWrong = true;
  await page.route('**/api/settings/profile', (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: own });
    if (isWrong) return route.fulfill({ status: 422, json: { error: { code: 'VALIDATION_FAILED', message: 'Revisa los datos marcados.', fields: { phone: 'Escribe los 10 dígitos del teléfono.' } } } });
    own = { ...own, ...route.request().postDataJSON() };
    return route.fulfill({ json: own });
  });
  await page.route('**/api/settings/profile/photo*', (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ contentType: 'image/png', body: pixel });
    own = { ...own, has_photo: route.request().method() === 'PUT' };
    return route.fulfill({ json: own });
  });
  await page.goto('/ajustes');
  await page.getByRole('list', { name: 'Secciones' }).getByRole('link', { name: /Mi perfil/ }).click();
  await expect(page).toHaveURL('/ajustes/perfil');
  await expect(page.getByLabel('Correo')).not.toBeEditable();
  await expect(page.getByRole('link', { name: 'Equipo y permisos' })).toHaveCount(0);
  expect((await new AxeBuilder({ page }).analyze()).violations.map(({ id }) => id)).toEqual([]);

  await page.getByLabel('Nombre').fill('Luis Pérez');
  await page.getByLabel('Teléfono').fill('123');
  await page.getByRole('button', { name: 'Guardar cambios' }).filter({ visible: true }).click();
  await expect(page.getByLabel('Teléfono')).toHaveAccessibleDescription(/10 dígitos/);

  // A photo is saved at once and does not lose what is written.
  await page.getByLabel('Subir foto').setInputFiles({ name: 'yo.png', mimeType: 'image/png', buffer: pixel });
  await expect(page.getByRole('img', { name: 'Tu foto' })).toBeVisible();
  await expect(page.getByLabel('Nombre')).toHaveValue('Luis Pérez');

  isWrong = false;
  await page.getByLabel('Teléfono').fill('7715550199');
  await page.getByRole('button', { name: 'Guardar cambios' }).filter({ visible: true }).click();
  await expect(page.getByText('Guardamos tus datos.')).toBeVisible();
  expect(own).toMatchObject({ name: 'Luis Pérez', phone: '7715550199', has_photo: true });
  await page.getByRole('button', { name: 'Quitar foto' }).click();
  await expect(page.getByRole('img', { name: 'Tu foto' })).toHaveCount(0);
});
