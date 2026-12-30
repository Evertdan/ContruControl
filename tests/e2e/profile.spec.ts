import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

test('a person edits their data and their photo', async ({ page, isMobile }) => {
  let own = { name: 'Luis Hernández', phone: '7715550100', email: 'luis@ejemplo.test', has_photo: false };
  await page.route('**/api/me', (route) => route.fulfill({ json: { profile: { name: own.name }, organization: { id: 'a', name: 'Constructora de Prueba', role: 'resident', project_ids: [], limits: {} } } }));
  let isWrong = true;
  await page.route('**/api/settings/security/sessions', (route) => route.fulfill({ json: { items: [] } }));
  await page.route('**/api/settings/security/two-steps', (route) => route.fulfill({ json: { is_on: false, recovery_codes: 0 } }));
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
  if (!isMobile) { // the sessions go under the data, as wide as them
    const [data, sessions] = [(await page.locator('#profile').boundingBox())!, (await page.getByRole('region', { name: 'Sesiones abiertas' }).boundingBox())!];
    expect(sessions.y).toBeGreaterThan(data.y + data.height);
    expect(Math.abs(sessions.width - data.width)).toBeLessThan(2);
  }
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

test('a person draws the signature, cleans it, saves it and deletes it', async ({ page }, { project }) => {
  let own = { name: 'Luis Hernández', phone: '7715550100', email: 'luis@ejemplo.test', has_photo: false, has_signature: false };
  const sent: Buffer[] = [];
  await page.route('**/api/me', (route) => route.fulfill({ json: { profile: { name: own.name }, organization: { id: 'a', name: 'Constructora de Prueba', role: 'manager', project_ids: [], limits: {} } } }));
  await page.route('**/api/settings/security/sessions', (route) => route.fulfill({ json: { items: [] } }));
  await page.route('**/api/settings/security/two-steps', (route) => route.fulfill({ json: { is_on: false, recovery_codes: 0 } }));
  await page.route('**/api/settings/profile', (route) => route.fulfill({ json: own }));
  await page.route('**/api/settings/profile/signature*', (route) => {
    const method = route.request().method();
    if (method === 'GET') return route.fulfill({ contentType: 'image/png', body: sent.at(-1) });
    if (method === 'PUT') sent.push(route.request().postDataBuffer()!);
    own = { ...own, has_signature: method === 'PUT' };
    return route.fulfill({ json: own });
  });
  await page.goto('/ajustes/perfil');
  await page.getByRole('button', { name: 'Agregar firma' }).click();
  const sheet = page.getByRole('dialog', { name: 'Tu firma' });
  const save = sheet.getByRole('button', { name: 'Guardar' });
  await expect(save).toBeDisabled();
  const draw = async () => {
    const box = (await sheet.getByRole('img', { name: 'Área de firma' }).boundingBox())!;
    await page.mouse.move(box.x + 20, box.y + 40);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 5 });
    await page.mouse.up();
  };
  await draw();
  await expect(save).toBeEnabled();
  await sheet.getByRole('button', { name: 'Limpiar' }).click();
  await expect(save).toBeDisabled();
  await draw();
  await expect(save).toBeEnabled();
  expect((await new AxeBuilder({ page }).analyze()).violations.map(({ id }) => id)).toEqual([]);
  await save.click();
  await expect(sheet).toBeHidden();
  await expect(page.getByRole('img', { name: 'Tu firma guardada' })).toBeVisible();
  expect(sent[0]!.subarray(1, 4).toString()).toBe('PNG');
  await page.getByRole('button', { name: 'Borrar firma' }).click();
  await expect(page.getByRole('img', { name: 'Tu firma guardada' })).toHaveCount(0);
  // A desktop has the sessions here; a phone, in their own screen.
  await expect(page.getByRole('heading', { name: 'Sesiones abiertas' })).toHaveCount(project.name === 'desktop' ? 1 : 0);
});
