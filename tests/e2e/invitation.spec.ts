import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const answer = (page: Page, status: number, json: object) => page.route('**/api/invitations/abc.def/accept', (route) => route.fulfill({ status, json }));
const accept = (page: Page) => page.getByRole('button', { name: 'Aceptar invitación' }).click();
const enter = (page: Page) => page.route('**/api/me', (route) => route.fulfill({ json: { profile: { name: 'Ana Torres' }, organization: { id: 'a', name: 'Constructora de Prueba', role: 'resident', project_ids: [] } } }));

test('who has no session enters first and comes back to the invitation', async ({ page }) => {
  await answer(page, 401, { error: { code: 'UNAUTHENTICATED' } });
  const opened = await page.goto('/invitacion/abc.def');
  expect(opened!.headers()).toMatchObject({ 'referrer-policy': 'no-referrer', 'x-robots-tag': 'noindex, nofollow' });
  await accept(page);
  await expect(page.getByText(/Entra o crea tu cuenta con el correo que recibió la invitación/)).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations.map(({ id }) => id)).toEqual([]);
  await page.getByRole('link', { name: 'Entrar' }).click();
  await page.route('**/api/auth/sign-in', (route) => route.fulfill({ json: { next: '/inicio' } }));
  await page.getByLabel('Correo').fill('ana@despacho.test');
  await page.getByLabel('Contraseña').fill('Obra segura 1');
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page).toHaveURL('/invitacion/abc.def');
  await answer(page, 200, { id: 'a' });
  await enter(page);
  await accept(page);
  await expect(page.getByText('Constructora de Prueba', { exact: true }).filter({ visible: true }).first()).toBeVisible();
  expect(await page.evaluate(() => sessionStorage.getItem('cc-invitation'))).toBeNull();
});

test('another account can leave, and a link that does not work says what to do', async ({ page }) => {
  await answer(page, 403, { error: { code: 'FORBIDDEN', message: 'Esta invitación es para otro correo.' } });
  await page.goto('/invitacion/abc.def');
  await accept(page);
  await expect(page.locator('.cc-alert[role=alert]')).toHaveText(/para otro correo/);
  await expect(page.getByRole('button', { name: 'Cerrar sesión' })).toBeVisible();
  await answer(page, 404, { error: { code: 'NOT_FOUND', message: 'Esta invitación ya no funciona. Pide a tu empresa que te envíe otra.' } });
  await accept(page);
  await expect(page.locator('.cc-alert[role=alert]')).toHaveText(/te envíe otra/);
  await expect(page.getByRole('button', { name: 'Cerrar sesión' })).toHaveCount(0);
});

test('who creates the account comes back to the invitation after the code', async ({ page }) => {
  await answer(page, 401, { error: { code: 'UNAUTHENTICATED' } });
  await page.goto('/invitacion/abc.def');
  await accept(page);
  await expect(page.getByRole('link', { name: 'Crear cuenta' })).toHaveAttribute('href', '/crear-cuenta');
  await page.evaluate(() => sessionStorage.setItem('cc-access-email', 'ana@despacho.test'));
  await page.goto('/verificar');
  await page.route('**/api/auth/verify', (route) => route.fulfill({ json: { next: '/inicio' } }));
  await page.getByLabel('Código de 6 dígitos').fill('123456');
  await page.getByRole('button', { name: 'Verificar' }).click();
  await expect(page).toHaveURL('/invitacion/abc.def');
});
