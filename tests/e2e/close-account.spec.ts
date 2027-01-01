import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

const later = new Date(Date.now() + 30 * 86_400_000).toISOString();
async function open(page: Page, { closes_at = null as string | null, role = 'admin', path = '/ajustes/cuenta/cerrar' } = {}) {
  await page.route('**/api/me', (route) => route.fulfill({ json: { user_id: 'ana', profile: { name: 'Ana' }, organization: { id: 'a', name: 'Constructora de Prueba', role, project_ids: [], limits: {} } } }));
  await page.route('**/api/settings/subscription', (route) => route.fulfill({ json: { closes_at } }));
  await page.route('**/api/account/export', (route) => route.fulfill({ json: { copy: null, left_today: 3 } }));
  await page.goto(path);
}
const violations = async (page: Page) => (await new AxeBuilder({ page }).analyze()).violations.map(({ id }) => id);
const notice = (page: Page) => page.getByText('Se pidió cerrar la cuenta de esta empresa.');

test('closing explains, offers the copy, asks for the name and can be taken back', async ({ page }) => {
  await open(page, { path: '/ajustes/cuenta' });
  await page.getByRole('link', { name: 'Cerrar la cuenta' }).click();
  await expect(page).toHaveURL('/ajustes/cuenta/cerrar');
  await expect(page.getByText('Durante 30 días todo sigue funcionando y puedes cancelar el cierre.')).toBeVisible();
  const row = page.getByRole('row').filter({ hasText: 'Nóminas y listas de raya' });
  await expect(row).toContainText('5 años');
  await expect(row).toContainText('Tu empresa');
  await expect(page.locator('tbody tr')).toHaveCount(6);
  await expect(page.getByRole('button', { name: 'Pedir una copia' })).toBeVisible();
  expect(await violations(page)).toEqual([]);

  let answer: { status?: number; json: object } = { status: 422, json: { error: { code: 'VALIDATION_FAILED', message: 'Confirma el cierre de la cuenta.', fields: { has_downloaded: 'Confirma que ya descargaste lo que debes conservar.', name: 'Escribe el nombre de la empresa como aparece en tu cuenta.' } } } };
  await page.route('**/api/account/close', (route) => route.fulfill(answer));
  const submit = page.getByRole('button', { name: 'Cerrar la cuenta' });
  await submit.click();
  await expect(page.getByText('Confirma que ya descargaste lo que debes conservar.')).toBeVisible();
  await expect(page.getByLabel('Nombre de la empresa')).toHaveAccessibleDescription(/como aparece en tu cuenta/);
  await expect(notice(page)).toHaveCount(0);

  answer = { json: { closes_at: later } };
  await page.getByLabel('Ya descargué lo que mi empresa debe conservar.').check();
  await page.getByLabel('Nombre de la empresa').fill('Constructora de Prueba');
  const sent = page.waitForRequest('**/api/account/close');
  await submit.click();
  expect((await sent).postDataJSON()).toEqual({ name: 'Constructora de Prueba', has_downloaded: true });
  await expect(page.getByRole('heading', { name: 'El cierre está pedido' })).toBeVisible();
  await expect(notice(page)).toBeVisible();
  expect(await violations(page)).toEqual([]);

  await page.getByRole('link', { name: 'Descargar la copia o cancelar el cierre' }).click();
  await page.route('**/api/account/close/cancel', (route) => route.fulfill({ json: { closes_at: null } }));
  await page.getByRole('button', { name: 'Cancelar el cierre' }).click();
  await expect(page.getByText('Cancelaste el cierre. La cuenta y sus datos siguen igual.')).toBeVisible();
  await expect(notice(page)).toHaveCount(0);
});

test('the notice is over the other screens, and only an Admin can go to the closing', async ({ page }) => {
  await open(page, { closes_at: later, path: '/ajustes' });
  await expect(notice(page)).toBeVisible();
  await expect(page.getByRole('link', { name: 'Ver el cierre' })).toHaveAttribute('href', '/ajustes/cuenta');
  await open(page, { closes_at: later, role: 'manager', path: '/ajustes' });
  await expect(notice(page)).toBeVisible();
  await expect(page.getByRole('link', { name: 'Ver el cierre' })).toHaveCount(0);
  await open(page, { closes_at: later, role: 'manager' });
  await expect(page.getByText('No tienes acceso a esta sección')).toBeVisible();
});

test('after the time it says so, and what cannot be cancelled is told', async ({ page }) => {
  await open(page, { closes_at: '2026-01-10T18:00:00Z', path: '/ajustes/cuenta' });
  await expect(page.getByText('El plazo para conservar la cuenta terminó el 10 ene 2026.')).toBeVisible();
  await page.route('**/api/account/close/cancel', (route) => route.fulfill({ status: 409, json: { error: { code: 'INVALID_TRANSITION', message: 'El plazo para conservar la cuenta terminó.' } } }));
  await page.getByRole('button', { name: 'Cancelar el cierre' }).click();
  await expect(page.getByText('El plazo para conservar la cuenta terminó.', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Cancelar el cierre' })).toBeVisible();
});

test('without a signal nothing is closed and what was written stays', async ({ page }) => {
  await open(page);
  await page.getByLabel('Nombre de la empresa').fill('Constructora de Prueba');
  await page.context().setOffline(true);
  await page.getByRole('button', { name: 'Cerrar la cuenta' }).click();
  await expect(page.getByText('Sin conexión. Conéctate a internet e intenta de nuevo.')).toBeVisible();
  await expect(page.getByLabel('Nombre de la empresa')).toHaveValue('Constructora de Prueba');
  await expect(notice(page)).toHaveCount(0);
});
