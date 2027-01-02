import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import { trial } from './plan';

const later = new Date(Date.now() + 30 * 86_400_000).toISOString();
/** What the server says with the erasing on; `off` is how it comes. */
const on = { closes_at: null as string | null, erases_at: null as string | null, can_cancel: true, must_ask_again: false, is_erasing: true, has_started: false };
const asked = { ...on, closes_at: later, erases_at: later };
const off = { ...on, is_erasing: false };
async function open(page: Page, { state = on, role = 'admin', path = '/ajustes/cuenta/cerrar' } = {}) {
  await page.route('**/api/me', (route) => route.fulfill({ json: { user_id: 'ana', profile: { name: 'Ana' }, organization: { id: 'a', name: 'Constructora de Prueba', role, project_ids: [], limits: {} } } }));
  await page.route('**/api/account/close', (route) => (route.request().method() === 'GET' ? route.fulfill({ json: state }) : route.continue()));
  await page.route('**/api/account/export', (route) => route.fulfill({ json: { copy: null, left_today: 3 } }));
  await page.route('**/api/settings/subscription', (route) => route.fulfill({ json: trial }));
  await page.goto(path);
}
const violations = async (page: Page) => (await new AxeBuilder({ page }).analyze()).violations.map(({ id }) => id);
const promise = /borran? (todo|todos|desde|las cuentas)|Desde el|30 días/;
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
  await expect(page.getByText('No incluye los PDF que hace la app: cotizaciones, estimaciones, recibos de pago, bitácoras, pedidos, recibos de cobro y reportes. Descárgalos desde cada pantalla.')).toBeVisible();
  await expect(page.getByText(/sincroniza los teléfonos de tu equipo/)).toBeVisible();
  await expect(page.getByText('También se borran las cuentas de las personas que no estén en otra empresa.')).toBeVisible();
  await expect(page.getByText(/la aceptación de los términos de cada persona borrada/)).toBeVisible();
  expect(await violations(page)).toEqual([]);

  let answer: { status?: number; json: object } = { status: 422, json: { error: { code: 'VALIDATION_FAILED', message: 'Confirma el cierre de la cuenta.', fields: { has_downloaded: 'Confirma que ya descargaste lo que debes conservar.', name: 'Escribe el nombre de la empresa como aparece en tu cuenta.' } } } };
  await page.route('**/api/account/close', (route) => (route.request().method() === 'POST' ? route.fulfill(answer) : route.fulfill({ json: on })));
  const submit = page.getByRole('button', { name: 'Cerrar la cuenta' });
  await submit.click();
  await expect(page.getByText('Confirma que ya descargaste lo que debes conservar.')).toBeVisible();
  await expect(page.getByLabel('Nombre de la empresa')).toHaveAccessibleDescription(/como aparece en tu cuenta/);
  await expect(notice(page)).toHaveCount(0);

  answer = { json: asked };
  await page.getByLabel('Ya descargué lo que mi empresa debe conservar, también los PDF.').check();
  await page.getByLabel('Nombre de la empresa').fill('Constructora de Prueba');
  const sent = page.waitForRequest((request) => request.method() === 'POST' && request.url().endsWith('/account/close'));
  await submit.click();
  expect((await sent).postDataJSON()).toEqual({ name: 'Constructora de Prueba', has_downloaded: true });
  await expect(page.getByRole('heading', { name: 'El cierre está pedido' })).toBeVisible();
  await expect(notice(page)).toBeVisible();
  expect(await violations(page)).toEqual([]);

  await page.getByRole('link', { name: 'Descargar la copia o cancelar el cierre' }).click();
  await page.route('**/api/account/close/cancel', (route) => route.fulfill({ json: on }));
  await page.getByRole('button', { name: 'Cancelar el cierre' }).click();
  await expect(page.getByText('Cancelaste el cierre. La cuenta y sus datos siguen igual.')).toBeVisible();
  await expect(notice(page)).toHaveCount(0);
});

test('the notice is over the other screens, and only an Admin can go to the closing', async ({ page }) => {
  await open(page, { state: asked, path: '/ajustes' });
  await expect(notice(page)).toBeVisible();
  await expect(page.getByRole('link', { name: 'Ver el cierre' })).toHaveAttribute('href', '/ajustes/cuenta');
  await open(page, { state: asked, role: 'manager', path: '/ajustes' });
  await expect(notice(page)).toBeVisible();
  await expect(page.getByRole('link', { name: 'Ver el cierre' })).toHaveCount(0);
  await open(page, { state: asked, role: 'manager' });
  await expect(page.getByText('No tienes acceso a esta sección')).toBeVisible();
});

test('after the time it says so, and what cannot be cancelled is told', async ({ page }) => {
  await open(page, { state: { ...asked, can_cancel: false }, path: '/ajustes/cuenta' });
  await expect(page.getByText('El plazo para cancelar el cierre terminó. Los datos se pueden borrar en cualquier momento.')).toBeVisible();
  await page.route('**/api/account/close/cancel', (route) => route.fulfill({ status: 409, json: { error: { code: 'INVALID_TRANSITION', message: 'El plazo para conservar la cuenta terminó.' } } }));
  await expect(page.getByRole('button', { name: 'Cancelar el cierre' })).toHaveCount(0);
  await open(page, { state: asked, path: '/ajustes/cuenta' }); // it ended while they looked
  await page.getByRole('button', { name: 'Cancelar el cierre' }).click();
  await expect(page.getByText('El plazo para conservar la cuenta terminó.', { exact: true })).toBeVisible();
});

test('once the erasing began every screen says so, with the erasing on or off', async ({ page }) => {
  for (const state of [{ ...asked, can_cancel: false, has_started: true }, { ...off, closes_at: later, can_cancel: false, has_started: true }]) {
    for (const path of ['/ajustes/cuenta/cerrar', '/ajustes/cuenta']) {
      await open(page, { state, path });
      await expect(page.getByText('El borrado de los datos de esta empresa ya empezó y no se puede cancelar.')).toBeVisible();
      await expect(page.getByText('Puede haber archivos que ya no existen. Ya no se puede agregar ni cambiar nada.')).toBeVisible();
      await expect(page.locator('main')).not.toContainText(/sigue funcionando|nuevo aviso|no se borra nada|Hasta entonces/);
      await expect(page.getByRole('button', { name: 'Cancelar el cierre' })).toHaveCount(0);
    }
  }
  expect(await violations(page)).toEqual([]);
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

test('with the erasing off no screen promises it, and the closing can be cancelled', async ({ page }) => {
  await open(page, { state: off });
  await expect(page.getByText('Por ahora no se borra nada: conservamos los datos.')).toBeVisible();
  await expect(page.locator('main')).not.toContainText(promise);
  expect(await violations(page)).toEqual([]);
  await open(page, { state: { ...off, closes_at: later } });
  await expect(page.getByRole('heading', { name: 'El cierre está pedido' })).toBeVisible();
  await expect(page.locator('main')).not.toContainText(promise);
  await open(page, { state: { ...off, closes_at: later }, path: '/ajustes/cuenta' });
  await expect(page.getByRole('button', { name: 'Cancelar el cierre' })).toBeVisible();
  await expect(page.locator('main')).not.toContainText(promise);
});

test('without knowing what the server does it promises nothing, and it can be tried again', async ({ page }) => {
  await open(page);
  await page.route('**/api/account/close', (route) => route.abort());
  await page.reload();
  await expect(page.getByText('No pudimos cargar el cierre')).toBeVisible();
  await expect(page.getByLabel('Nombre de la empresa')).toHaveCount(0);
  await page.route('**/api/account/close', (route) => route.fulfill({ json: { ...asked, erases_at: null, must_ask_again: true } }));
  await page.getByRole('button', { name: 'Reintentar' }).click();
  await expect(page.getByLabel('Nombre de la empresa')).toBeVisible(); // a closing of nobody knows who is asked again
});
