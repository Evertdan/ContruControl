import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

const [here, there] = [{ id: 'aqui', device: 'Chrome en Android', entered_at: new Date().toISOString(), is_this: true }, { id: 'otra', device: 'Chrome en Windows', entered_at: '2026-01-05T18:20:00Z', is_this: false }];

test('a person sees their sessions, closes another one and changes the password', async ({ page }) => {
  let items = [here, there];
  await page.route('**/api/me', (route) => route.fulfill({ json: { profile: { name: 'Luis Hernández' }, organization: { id: 'a', name: 'Constructora de Prueba', role: 'resident', project_ids: [], limits: {} } } }));
  await page.route('**/api/settings/security/sessions', (route) => route.fulfill({ json: { items } }));
  await page.goto('/ajustes');
  await page.getByRole('list', { name: 'Secciones' }).getByRole('link', { name: /Seguridad/ }).click();
  await expect(page).toHaveURL('/ajustes/seguridad');
  await expect(page.getByText('Este dispositivo')).toBeVisible();
  const row = page.getByRole('listitem').filter({ hasText: 'Este dispositivo' });
  const [name, detail] = [(await row.locator('strong').boundingBox())!, (await row.locator('small').boundingBox())!];
  expect(detail.y).toBeGreaterThanOrEqual(name.y + name.height); // each one in its own line
  const violations = async () => (await new AxeBuilder({ page }).analyze()).violations.map(({ id }) => id);
  expect(await violations()).toEqual([]);

  await page.route('**/api/settings/security/sessions/otra', (route) => { items = [here]; return route.fulfill({ status: 204 }); });
  await page.getByRole('button', { name: 'Cerrar la sesión de Chrome en Windows' }).click();
  await expect(page.getByRole('dialog')).toContainText('Lo que no haya subido se pierde.');
  await page.getByRole('dialog').getByRole('button', { name: 'Cerrar sesión' }).click();
  await expect(page.getByText('Cerramos la sesión de Chrome en Windows.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Cerrar la sesión de Chrome en Windows' })).toHaveCount(0);

  let answer: { status: number; json?: object } = { status: 422, json: { error: { code: 'VALIDATION_FAILED', message: 'Revisa los datos marcados.', fields: { current_password: 'Esta no es tu contraseña actual.' } } } };
  const sent: object[] = [];
  await page.route('**/api/settings/security/password', (route) => { sent.push(route.request().postDataJSON()); return route.fulfill(answer); });
  await page.getByRole('button', { name: 'Cambiar contraseña' }).click();
  await page.getByLabel('Contraseña actual').fill('Obra segura 1');
  await page.getByLabel('Contraseña nueva').fill('Otra segura 2');
  await page.getByRole('button', { name: 'Guardar contraseña' }).click();
  await expect(page.getByLabel('Contraseña actual')).toHaveAccessibleDescription(/no es tu contraseña actual/);
  expect(await violations()).toEqual([]);
  answer = { status: 204 };
  await page.getByRole('button', { name: 'Guardar contraseña' }).click();
  await expect(page.getByText('Cambiamos tu contraseña y cerramos tus otras sesiones.')).toBeVisible();
  expect(sent.at(-1)).toEqual({ current_password: 'Obra segura 1', password: 'Otra segura 2' });
});
