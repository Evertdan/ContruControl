import { expect, test } from '@playwright/test';
import { legible } from './legible';

const [here, there] = [{ id: 'aqui', device: 'Chrome en Android', entered_at: new Date().toISOString(), is_this: true }, { id: 'otra', device: 'Chrome en Windows', entered_at: '2026-01-05T18:20:00Z', is_this: false }];

test('a person sees their sessions, closes another one and changes the password', async ({ page }) => {
  let items = [here, there];
  await page.route('**/api/me', (route) => route.fulfill({ json: { profile: { name: 'Luis Hernández' }, organization: { id: 'a', name: 'Constructora de Prueba', role: 'resident', project_ids: [], limits: {} } } }));
  await page.route('**/api/settings/security/sessions', (route) => route.fulfill({ json: { items } }));
  await page.route('**/api/settings/security/two-steps', (route) => route.fulfill({ json: { is_on: false, recovery_codes: 0 } }));
  await page.goto('/ajustes');
  await page.getByRole('list', { name: 'Secciones' }).getByRole('link', { name: /Seguridad/ }).click();
  await expect(page).toHaveURL('/ajustes/seguridad');
  await expect(page.getByText('Este dispositivo')).toBeVisible();
  const row = page.getByRole('listitem').filter({ hasText: 'Este dispositivo' });
  const [name, detail] = [(await row.locator('strong').boundingBox())!, (await row.locator('small').boundingBox())!];
  expect(detail.y).toBeGreaterThanOrEqual(name.y + name.height); // each one in its own line
  const violations = () => legible(page);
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

test('an Admin is told to turn on the two steps, keeps the codes and turns them off', async ({ page, isMobile }) => {
  let state = { is_on: false, recovery_codes: 0 };
  const sent: [string, object][] = [];
  const codes = ['abcde-23456', 'fghjk-34567'];
  await page.route('**/api/me', (route) => route.fulfill({ json: { profile: { name: 'Roberto López' }, organization: { id: 'a', name: 'Constructora de Prueba', role: 'admin', project_ids: [], limits: {} } } }));
  await page.route('**/api/settings/security/sessions', (route) => route.fulfill({ json: { items: [here] } }));
  await page.route('**/api/settings/security/two-steps', (route) => {
    const method = route.request().method();
    if (method === 'GET') return route.fulfill({ json: state });
    const body = route.request().postDataJSON();
    sent.push([method, body]);
    if (method === 'POST') return route.fulfill({ json: { uri: 'otpauth://totp/ContruControl:ana?secret=ABCDEFGH', key: 'ABCDEFGH', recovery_codes: codes } });
    if (body.code === '000000') return route.fulfill({ status: 422, json: { error: { code: 'VALIDATION_FAILED', message: 'Revisa los datos marcados.', fields: { code: 'El código no es correcto.' } } } });
    state = method === 'PUT' ? { is_on: true, recovery_codes: 2 } : { is_on: false, recovery_codes: 0 };
    return route.fulfill({ status: 204 });
  });
  const violations = () => legible(page);
  await page.goto('/ajustes/seguridad');
  const [advice, control] = [page.getByText(/Como Admin, tu cuenta abre/), page.getByRole('checkbox', { name: /Verificación en dos pasos/ })];
  await expect(advice).toBeVisible();
  expect(await violations()).toEqual([]);
  await control.click();
  await page.getByLabel('Tu contraseña').fill('Obra segura 1');
  await page.getByRole('button', { name: 'Continuar' }).click();
  await expect(page.getByText('ABCD EFGH')).toBeVisible();
  await expect(page.getByRole('img', { name: 'Código QR para tu aplicación de códigos' })).toBeVisible({ visible: !isMobile }); // the phone opens its own application
  await expect(page.getByText(/grega una cuenta con esta clave:$/).filter({ visible: true })).toHaveText(isMobile ? 'Agrega una cuenta con esta clave:' : 'O agrega una cuenta con esta clave:');
  if (!isMobile) {
    const [code, sheet] = [(await page.locator('.cc-qr').boundingBox())!, (await page.getByRole('dialog').boundingBox())!];
    expect(Math.abs(code.x + code.width / 2 - sheet.x - sheet.width / 2)).toBeLessThan(1);
  }
  await expect(page.getByRole('link', { name: 'Abrir en mi aplicación' })).toHaveAttribute('href', /^otpauth:/);
  expect(await violations()).toEqual([]);
  const code = page.getByLabel('Código de 6 dígitos');
  await code.fill('000000');
  await page.getByRole('button', { name: 'Activar' }).click();
  await expect(code).toHaveAccessibleDescription('El código no es correcto.');
  await code.fill('123456');
  await page.getByRole('button', { name: 'Activar' }).click();
  await expect(page.getByRole('list', { name: 'Códigos de recuperación' }).getByRole('listitem')).toHaveText(codes);
  expect(await violations()).toEqual([]);
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: 'Descargar' }).click()]);
  expect(file.suggestedFilename()).toBe('contrucontrol-codigos.txt');
  await page.getByRole('button', { name: 'Ya los guardé' }).click();
  await expect(page.getByText(codes[0]!)).toHaveCount(0);
  await expect(control).toBeChecked();
  await expect(advice).toHaveCount(0);
  await expect(page.getByText('Te quedan 2 códigos de recuperación.')).toBeVisible();
  await control.click();
  await page.getByLabel('Tu contraseña').fill('Obra segura 1');
  await page.getByRole('button', { name: 'Desactivar' }).click();
  await expect(control).not.toBeChecked();
  expect(sent).toEqual([['POST', { password: 'Obra segura 1' }], ['PUT', { code: '000000' }], ['PUT', { code: '123456' }], ['DELETE', { password: 'Obra segura 1' }]]);
});
